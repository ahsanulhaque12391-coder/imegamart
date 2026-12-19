<?php
/**
 * Customer login by SMS code.
 *
 * Same verifier rules as reset_tokens.php: the 6-digit code is stored only as a
 * slow hash, a wrong guess costs budget before the hash is checked, and a code
 * is consumed by exactly one caller. Limits are per phone number (any IP), so
 * rotating addresses does not buy more sends or more guesses.
 */
require_once __DIR__ . '/db_time.php';

const OTP_LIFETIME_SECONDS = 300;
const OTP_MAX_ATTEMPTS = 5;            // wrong guesses per code
const OTP_RESEND_SECONDS = 60;         // gap between two sends to one phone
const OTP_SENDS_PER_HOUR = 5;
const OTP_SENDS_PER_DAY = 10;
const OTP_FAILS_BEFORE_LOCK = 10;      // wrong guesses per phone, across codes
const OTP_LOCK_SECONDS = 3600;

function otpSchema(PDO $pdo): void
{
    $pdo->exec("CREATE TABLE IF NOT EXISTS customer_otps (
        id INT AUTO_INCREMENT PRIMARY KEY,
        phone CHAR(11) NOT NULL,
        code_hash VARCHAR(255) NOT NULL,
        attempts INT NOT NULL DEFAULT 0,
        expires_at DATETIME NOT NULL,
        used_at DATETIME DEFAULT NULL,
        created_ip VARCHAR(45) DEFAULT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_otp_phone (phone, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}

/** Seconds until this phone may try again, or 0 when it is not locked. */
function otpLockedFor(PDO $pdo, string $phone): int
{
    $stmt = $pdo->prepare(
        "SELECT COALESCE(SUM(attempts), 0) AS fails, TIMESTAMPDIFF(SECOND, MAX(created_at), NOW()) AS age
           FROM customer_otps
          WHERE phone = ? AND created_at > (NOW() - INTERVAL " . OTP_LOCK_SECONDS . " SECOND)"
    );
    $stmt->execute([$phone]);
    $row = $stmt->fetch();
    if ((int) ($row['fails'] ?? 0) < OTP_FAILS_BEFORE_LOCK) {
        return 0;
    }
    return max(1, OTP_LOCK_SECONDS - (int) $row['age']);
}

/**
 * Issue a code for a phone, enforcing the send limits.
 *
 * @return array{ok:bool, reason:string, retryAfter:int, code:string}
 *   reason: '' | 'wait' (resend gap) | 'limit' (hourly/daily cap) | 'locked'
 *   The plaintext code is returned once, for the SMS. It is never stored or logged.
 */
function otpIssue(PDO $pdo, string $phone, ?string $ip = null): array
{
    otpSchema($pdo);
    $refuse = static function (string $reason, int $retry): array {
        return ['ok' => false, 'reason' => $reason, 'retryAfter' => max(1, $retry), 'code' => ''];
    };

    $locked = otpLockedFor($pdo, $phone);
    if ($locked > 0) {
        return $refuse('locked', $locked);
    }

    $stmt = $pdo->prepare(
        "SELECT
            SUM(created_at > (NOW() - INTERVAL 1 HOUR)) AS last_hour,
            COUNT(*) AS last_day,
            TIMESTAMPDIFF(SECOND, MAX(created_at), NOW()) AS since_last
           FROM customer_otps
          WHERE phone = ? AND created_at > (NOW() - INTERVAL 1 DAY)"
    );
    $stmt->execute([$phone]);
    $row = $stmt->fetch();
    if ($row && $row['since_last'] !== null && (int) $row['since_last'] < OTP_RESEND_SECONDS) {
        return $refuse('wait', OTP_RESEND_SECONDS - (int) $row['since_last']);
    }
    if ((int) ($row['last_hour'] ?? 0) >= OTP_SENDS_PER_HOUR) {
        return $refuse('limit', 3600);
    }
    if ((int) ($row['last_day'] ?? 0) >= OTP_SENDS_PER_DAY) {
        return $refuse('limit', 86400);
    }

    $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);

    // Only the newest code works.
    $pdo->prepare("UPDATE customer_otps SET used_at = NOW() WHERE phone = ? AND used_at IS NULL")->execute([$phone]);
    $pdo->prepare(
        "INSERT INTO customer_otps (phone, code_hash, expires_at, created_ip) VALUES (?, ?, ?, ?)"
    )->execute([$phone, password_hash($code, PASSWORD_DEFAULT), dbAt($pdo, OTP_LIFETIME_SECONDS), $ip !== null ? mb_substr($ip, 0, 45) : null]);

    return ['ok' => true, 'reason' => '', 'retryAfter' => OTP_RESEND_SECONDS, 'code' => $code];
}

/**
 * Check a code. Counts the attempt first, consumes the code on success.
 *
 * @return array{ok:bool, reason:string, retryAfter:int}
 *   reason: '' | 'bad_code' | 'expired' (no live code) | 'too_many_attempts' | 'locked'
 */
function otpVerify(PDO $pdo, string $phone, string $code): array
{
    otpSchema($pdo);
    $locked = otpLockedFor($pdo, $phone);
    if ($locked > 0) {
        return ['ok' => false, 'reason' => 'locked', 'retryAfter' => $locked];
    }

    $stmt = $pdo->prepare(
        "SELECT * FROM customer_otps
          WHERE phone = ? AND used_at IS NULL AND expires_at > NOW()
          ORDER BY id DESC LIMIT 1"
    );
    $stmt->execute([$phone]);
    $row = $stmt->fetch();
    if (!$row) {
        return ['ok' => false, 'reason' => 'expired', 'retryAfter' => 0];
    }
    if ((int) $row['attempts'] >= OTP_MAX_ATTEMPTS) {
        $pdo->prepare("UPDATE customer_otps SET used_at = NOW() WHERE id = ?")->execute([$row['id']]);
        return ['ok' => false, 'reason' => 'too_many_attempts', 'retryAfter' => 0];
    }

    $pdo->prepare("UPDATE customer_otps SET attempts = attempts + 1 WHERE id = ?")->execute([$row['id']]);
    if (!preg_match('/^\d{6}$/', $code) || !password_verify($code, (string) $row['code_hash'])) {
        if ((int) $row['attempts'] + 1 >= OTP_MAX_ATTEMPTS) {
            $pdo->prepare("UPDATE customer_otps SET used_at = NOW() WHERE id = ?")->execute([$row['id']]);
            return ['ok' => false, 'reason' => 'too_many_attempts', 'retryAfter' => 0];
        }
        return ['ok' => false, 'reason' => 'bad_code', 'retryAfter' => 0];
    }

    // The successful guess is not a failure: reset it so it does not count toward the lock.
    $consume = $pdo->prepare("UPDATE customer_otps SET used_at = NOW(), attempts = attempts - 1 WHERE id = ? AND used_at IS NULL");
    $consume->execute([$row['id']]);
    if ($consume->rowCount() !== 1) {
        return ['ok' => false, 'reason' => 'expired', 'retryAfter' => 0];
    }
    return ['ok' => true, 'reason' => '', 'retryAfter' => 0];
}
// shortcut: old rows are never purged (at most 10 per phone per day, tiny); add a cron DELETE if the table grows.
