<?php
/**
 * Account recovery challenges — customer and admin, kept strictly apart.
 *
 * Replaces two unsafe designs found in the existing code:
 *
 *  1. Customer reset codes were stored as plaintext JSON in `site_settings`
 *     under `customer_reset_<email>`. The public settings endpoint used a
 *     denylist that did not match that prefix, so an unauthenticated GET
 *     returned every pending code together with the victim's email. Verified
 *     by request, not by reading.
 *  2. Admin `reset_token` values were stored in the clear, so a database read
 *     handed over every live reset link.
 *
 * Design, following the OWASP Forgot Password cheat sheet:
 *  - URL tokens: 256 bits of randomness, stored as SHA-256. Fast hashing is
 *    correct here — the token is already high-entropy, so there is nothing to
 *    brute force, and we need constant-time lookup by hash.
 *  - Numeric codes: only 6 digits, so they get a slow hash (password_hash) AND
 *    a hard attempt limit. Entropy is too low to rely on the hash alone.
 *  - Every challenge is scoped to (account_type, account_id, purpose). A
 *    customer token can never reset an admin, and a reset token can never
 *    verify an email address.
 *  - Consumption is atomic: one UPDATE ... WHERE used_at IS NULL. A replayed
 *    token loses the race and is rejected.
 */
require_once __DIR__ . '/db_time.php';
require_once __DIR__ . '/logger.php';
require_once __DIR__ . '/env.php';

const RESET_PURPOSE_PASSWORD = 'password_reset';
const RESET_PURPOSE_VERIFY   = 'verify_email';

const RESET_ACCOUNT_CUSTOMER = 'customer';
const RESET_ACCOUNT_ADMIN    = 'admin';

/** Default lifetime in minutes; short, and configurable through protected settings. */
function resetLifetimeMinutes(PDO $pdo): int
{
    try {
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'auth_policy'");
        $stmt->execute();
        $row = $stmt->fetch();
        if ($row) {
            $policy = json_decode((string) $row['setting_value'], true);
            if (is_array($policy) && isset($policy['reset_lifetime_minutes'])) {
                return max(5, min(60, (int) $policy['reset_lifetime_minutes']));
            }
        }
    } catch (PDOException $e) {
        /* fall through to the default */
    }
    return 15;
}

function resetSchema(PDO $pdo): void
{
    $pdo->exec("CREATE TABLE IF NOT EXISTS password_resets (
        id INT AUTO_INCREMENT PRIMARY KEY,
        account_type VARCHAR(12) NOT NULL,
        account_id INT NOT NULL,
        email VARCHAR(190) NOT NULL,
        purpose VARCHAR(24) NOT NULL DEFAULT 'password_reset',
        token_hash CHAR(64) NOT NULL,
        code_hash VARCHAR(255) DEFAULT NULL,
        attempts INT NOT NULL DEFAULT 0,
        max_attempts INT NOT NULL DEFAULT 5,
        expires_at DATETIME NOT NULL,
        used_at DATETIME DEFAULT NULL,
        created_ip VARCHAR(45) DEFAULT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_reset_token (token_hash),
        INDEX idx_reset_account (account_type, account_id, purpose),
        INDEX idx_reset_expiry (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}

/** SHA-256 of a URL token. High-entropy input, so a fast hash is appropriate. */
function resetHashToken(string $token): string
{
    return hash('sha256', $token);
}

/**
 * Issue a challenge. Any earlier unused challenge for the same account and
 * purpose is invalidated first, so only the newest link/code works.
 *
 * @return array{token:string, code:string, expires_at:string}
 *   The plaintext token and code are returned ONCE, for the email. They are
 *   never stored, logged or returned again.
 */
function resetIssue(
    PDO $pdo,
    string $accountType,
    int $accountId,
    string $email,
    string $purpose = RESET_PURPOSE_PASSWORD,
    ?string $ip = null
): array {
    resetSchema($pdo);

    $minutes = resetLifetimeMinutes($pdo);
    $token = bin2hex(random_bytes(32));
    $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);

    // Invalidate prior challenges for this account+purpose.
    $pdo->prepare(
        "UPDATE password_resets SET used_at = NOW()
          WHERE account_type = ? AND account_id = ? AND purpose = ? AND used_at IS NULL"
    )->execute([$accountType, $accountId, $purpose]);

    $pdo->prepare(
        "INSERT INTO password_resets
            (account_type, account_id, email, purpose, token_hash, code_hash, expires_at, created_ip)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    )->execute([
        $accountType,
        $accountId,
        mb_substr($email, 0, 190),
        $purpose,
        resetHashToken($token),
        password_hash($code, PASSWORD_DEFAULT),
        dbAt($pdo, $minutes * 60),
        $ip !== null ? mb_substr($ip, 0, 45) : null,
    ]);

    return ['token' => $token, 'code' => $code, 'expires_at' => dbAt($pdo, $minutes * 60), 'minutes' => $minutes];
}

/**
 * Look up a live challenge by URL token, scoped to the expected account type
 * and purpose. Returns null for anything expired, used, or belonging to a
 * different account type — a customer token handed to the admin endpoint finds
 * nothing at all.
 */
function resetFindByToken(PDO $pdo, string $token, string $accountType, string $purpose = RESET_PURPOSE_PASSWORD): ?array
{
    resetSchema($pdo);
    if ($token === '' || strlen($token) !== 64) {
        return null;
    }
    $stmt = $pdo->prepare(
        "SELECT * FROM password_resets
          WHERE token_hash = ? AND account_type = ? AND purpose = ?
            AND used_at IS NULL AND expires_at > NOW()
          LIMIT 1"
    );
    $stmt->execute([resetHashToken($token), $accountType, $purpose]);
    $row = $stmt->fetch();
    return $row ?: null;
}

/**
 * Verify a 6-digit code for an account. Counts the attempt FIRST so a failed
 * guess always costs budget, then checks the slow hash.
 *
 * @return array{ok:bool, reason:string, row:?array}
 */
function resetVerifyCode(
    PDO $pdo,
    string $accountType,
    int $accountId,
    string $code,
    string $purpose = RESET_PURPOSE_PASSWORD
): array {
    resetSchema($pdo);

    $stmt = $pdo->prepare(
        "SELECT * FROM password_resets
          WHERE account_type = ? AND account_id = ? AND purpose = ?
            AND used_at IS NULL AND expires_at > NOW()
          ORDER BY id DESC LIMIT 1"
    );
    $stmt->execute([$accountType, $accountId, $purpose]);
    $row = $stmt->fetch();
    if (!$row) {
        return ['ok' => false, 'reason' => 'not_found', 'row' => null];
    }

    if ((int) $row['attempts'] >= (int) $row['max_attempts']) {
        // Burn the challenge rather than leaving it to be ground down.
        $pdo->prepare("UPDATE password_resets SET used_at = NOW() WHERE id = ?")->execute([$row['id']]);
        return ['ok' => false, 'reason' => 'too_many_attempts', 'row' => null];
    }

    $pdo->prepare("UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?")->execute([$row['id']]);

    if (!password_verify($code, (string) $row['code_hash'])) {
        return ['ok' => false, 'reason' => 'bad_code', 'row' => null];
    }

    return ['ok' => true, 'reason' => '', 'row' => $row];
}

/**
 * Consume a challenge exactly once. Returns true only for the caller that won
 * the race; a replay returns false and changes nothing.
 */
function resetConsume(PDO $pdo, int $id): bool
{
    $stmt = $pdo->prepare("UPDATE password_resets SET used_at = NOW() WHERE id = ? AND used_at IS NULL");
    $stmt->execute([$id]);
    return $stmt->rowCount() === 1;
}

/** Drop expired/consumed rows. Safe to run from cron. */
function resetPurge(PDO $pdo): int
{
    resetSchema($pdo);
    $stmt = $pdo->prepare("DELETE FROM password_resets WHERE expires_at < (NOW() - INTERVAL 2 DAY)");
    $stmt->execute();
    return $stmt->rowCount();
}

/**
 * Build a link from a trusted HTTPS base, never from the incoming Host header.
 * Host-header injection would otherwise let an attacker mail a victim a reset
 * link pointing at a server they control.
 */
function resetAppUrl(): string
{
    $appUrl = (string) envGet('APP_URL', '');
    if ($appUrl !== '' && preg_match('#^https://[A-Za-z0-9.\-]+(/.*)?$#', $appUrl)) {
        return rtrim($appUrl, '/');
    }
    if (defined('SITE_DOMAIN') && SITE_DOMAIN !== '*' && strpos((string) SITE_DOMAIN, 'https://') === 0) {
        return rtrim((string) SITE_DOMAIN, '/');
    }
    // No trusted base configured: emit a code-only flow rather than a poisoned link.
    return '';
}

/**
 * Equalise work on the "account does not exist" path so response time does not
 * disclose whether an email is registered.
 */
function resetDummyWork(): void
{
    password_hash(bin2hex(random_bytes(8)), PASSWORD_DEFAULT);
}
