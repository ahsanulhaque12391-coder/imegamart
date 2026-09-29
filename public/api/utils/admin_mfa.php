<?php
/**
 * Admin TOTP multi-factor authentication (RFC 6238 / RFC 4226).
 *
 * Design points the spec calls for:
 *  - Per-admin seeds, encrypted at rest with a key from the private .env
 *    (APP_ENCRYPTION_KEY), not from the database credentials — a DB dump alone
 *    must not yield working second factors.
 *  - Enrollment is only completed after the admin proves one live code, so a
 *    mis-scanned QR cannot lock anyone out.
 *  - Recovery codes are single-use and stored hashed, never in the clear.
 *  - A password reset does NOT silently disable MFA.
 *  - Verification is attempt-limited and rejects replay of the same time step.
 *
 * No Composer here, so TOTP is implemented directly. It is ~40 lines of
 * well-specified arithmetic and is covered by the RFC 6238 test vectors in
 * tests/php/test_mfa.php.
 */
require_once __DIR__ . '/env.php';
require_once __DIR__ . '/logger.php';
require_once __DIR__ . '/db_time.php';

const MFA_PERIOD = 30;      // seconds per step
const MFA_DIGITS = 6;
const MFA_WINDOW = 1;       // accept +/- one step for clock drift
const MFA_MAX_ATTEMPTS = 5;

function mfaSchema(PDO $pdo): void
{
    $pdo->exec("CREATE TABLE IF NOT EXISTS admin_mfa (
        admin_id INT NOT NULL PRIMARY KEY,
        secret_enc TEXT NOT NULL,
        status VARCHAR(12) NOT NULL DEFAULT 'pending',
        last_step BIGINT DEFAULT NULL,
        failed_attempts INT NOT NULL DEFAULT 0,
        locked_until DATETIME DEFAULT NULL,
        enrolled_at DATETIME DEFAULT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    $pdo->exec("CREATE TABLE IF NOT EXISTS admin_mfa_recovery (
        id INT AUTO_INCREMENT PRIMARY KEY,
        admin_id INT NOT NULL,
        code_hash VARCHAR(255) NOT NULL,
        used_at DATETIME DEFAULT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_mfa_recovery_admin (admin_id, used_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}

/**
 * 32-byte key for seed encryption. Prefers APP_ENCRYPTION_KEY from the private
 * .env; falls back to the existing installation-derived key so an operator who
 * has not set one yet still gets encryption rather than plaintext.
 */
function mfaKey(): string
{
    $configured = (string) envGet('APP_ENCRYPTION_KEY', '');
    if (strlen($configured) >= 32) {
        return hash('sha256', $configured, true);
    }
    require_once __DIR__ . '/crypto.php';
    return hash('sha256', getEncryptionKey() . ':admin_mfa', true);
}

function mfaEncrypt(string $plaintext): string
{
    $key = mfaKey();
    $iv = random_bytes(16);
    $ct = openssl_encrypt($plaintext, 'aes-256-cbc', $key, OPENSSL_RAW_DATA, $iv);
    $mac = hash_hmac('sha256', $iv . $ct, $key, true);
    return base64_encode($iv . $mac . $ct);
}

function mfaDecrypt(string $encoded): ?string
{
    $raw = base64_decode($encoded, true);
    if ($raw === false || strlen($raw) < 48) {
        return null;
    }
    $key = mfaKey();
    $iv = substr($raw, 0, 16);
    $mac = substr($raw, 16, 32);
    $ct = substr($raw, 48);
    // Authenticate before decrypting.
    if (!hash_equals(hash_hmac('sha256', $iv . $ct, $key, true), $mac)) {
        return null;
    }
    $pt = openssl_decrypt($ct, 'aes-256-cbc', $key, OPENSSL_RAW_DATA, $iv);
    return $pt === false ? null : $pt;
}

// ── Base32 (RFC 4648), as authenticator apps expect ──────────────────────────

const MFA_B32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function mfaBase32Encode(string $bytes): string
{
    $bits = '';
    for ($i = 0, $n = strlen($bytes); $i < $n; $i++) {
        $bits .= str_pad(decbin(ord($bytes[$i])), 8, '0', STR_PAD_LEFT);
    }
    $out = '';
    foreach (str_split($bits, 5) as $chunk) {
        $out .= MFA_B32_ALPHABET[bindec(str_pad($chunk, 5, '0', STR_PAD_RIGHT))];
    }
    return $out;
}

function mfaBase32Decode(string $b32): string
{
    $b32 = strtoupper(preg_replace('/[^A-Z2-7]/i', '', $b32) ?? '');
    $bits = '';
    for ($i = 0, $n = strlen($b32); $i < $n; $i++) {
        $pos = strpos(MFA_B32_ALPHABET, $b32[$i]);
        if ($pos === false) {
            continue;
        }
        $bits .= str_pad(decbin($pos), 5, '0', STR_PAD_LEFT);
    }
    $out = '';
    foreach (str_split($bits, 8) as $chunk) {
        if (strlen($chunk) === 8) {
            $out .= chr(bindec($chunk));
        }
    }
    return $out;
}

/** HOTP for one counter value (RFC 4226). */
function mfaHotp(string $secretBytes, int $counter): string
{
    $binCounter = pack('J', $counter);                     // 64-bit big-endian
    $hash = hash_hmac('sha1', $binCounter, $secretBytes, true);
    $offset = ord($hash[19]) & 0x0F;
    $value = ((ord($hash[$offset]) & 0x7F) << 24)
        | ((ord($hash[$offset + 1]) & 0xFF) << 16)
        | ((ord($hash[$offset + 2]) & 0xFF) << 8)
        | (ord($hash[$offset + 3]) & 0xFF);
    return str_pad((string) ($value % (10 ** MFA_DIGITS)), MFA_DIGITS, '0', STR_PAD_LEFT);
}

/** TOTP for a timestamp (RFC 6238). */
function mfaTotp(string $base32Secret, ?int $timestamp = null): string
{
    $timestamp = $timestamp ?? time();
    return mfaHotp(mfaBase32Decode($base32Secret), intdiv($timestamp, MFA_PERIOD));
}

function mfaCurrentStep(?int $timestamp = null): int
{
    return intdiv($timestamp ?? time(), MFA_PERIOD);
}

/**
 * Check a code against the accepted drift window.
 * @return int|null the matching step, or null when nothing matches
 */
function mfaMatchStep(string $base32Secret, string $code, ?int $timestamp = null): ?int
{
    $code = preg_replace('/\D/', '', $code) ?? '';
    if (strlen($code) !== MFA_DIGITS) {
        return null;
    }
    $secretBytes = mfaBase32Decode($base32Secret);
    $current = mfaCurrentStep($timestamp);
    for ($drift = -MFA_WINDOW; $drift <= MFA_WINDOW; $drift++) {
        if (hash_equals(mfaHotp($secretBytes, $current + $drift), $code)) {
            return $current + $drift;
        }
    }
    return null;
}

// ── Enrollment and verification ─────────────────────────────────────────────

/** Begin enrollment. The secret stays `pending` until one live code proves it. */
function mfaBeginEnrollment(PDO $pdo, int $adminId, string $accountLabel): array
{
    mfaSchema($pdo);
    $secret = mfaBase32Encode(random_bytes(20));   // 160-bit, per RFC 4226
    $pdo->prepare(
        "INSERT INTO admin_mfa (admin_id, secret_enc, status, failed_attempts)
         VALUES (?, ?, 'pending', 0)
         ON DUPLICATE KEY UPDATE secret_enc = VALUES(secret_enc), status = 'pending',
                                 failed_attempts = 0, locked_until = NULL, last_step = NULL"
    )->execute([$adminId, mfaEncrypt($secret)]);

    $issuer = rawurlencode('I Mega Mart');
    $label = rawurlencode($accountLabel);
    return [
        'secret' => $secret,
        // otpauth:// is consumed by the authenticator app; it carries the seed
        // by design and is shown once, to the enrolling admin only.
        'otpauth' => "otpauth://totp/$issuer:$label?secret=$secret&issuer=$issuer&digits="
            . MFA_DIGITS . '&period=' . MFA_PERIOD,
    ];
}

function mfaStatus(PDO $pdo, int $adminId): array
{
    mfaSchema($pdo);
    $stmt = $pdo->prepare("SELECT status, enrolled_at, locked_until, failed_attempts FROM admin_mfa WHERE admin_id = ?");
    $stmt->execute([$adminId]);
    $row = $stmt->fetch();
    if (!$row) {
        return ['enrolled' => false, 'status' => 'none', 'locked' => false, 'recoveryRemaining' => 0];
    }
    $remaining = $pdo->prepare("SELECT COUNT(*) c FROM admin_mfa_recovery WHERE admin_id = ? AND used_at IS NULL");
    $remaining->execute([$adminId]);
    return [
        'enrolled' => $row['status'] === 'active',
        'status' => (string) $row['status'],
        'locked' => $row['locked_until'] !== null && strtotime((string) $row['locked_until']) > time(),
        'recoveryRemaining' => (int) $remaining->fetch()['c'],
    ];
}

/**
 * Verify a TOTP code. On success during enrollment the seed becomes active.
 *
 * @return array{ok:bool, reason:string}
 */
function mfaVerify(PDO $pdo, int $adminId, string $code, bool $completingEnrollment = false): array
{
    mfaSchema($pdo);
    $stmt = $pdo->prepare("SELECT * FROM admin_mfa WHERE admin_id = ?");
    $stmt->execute([$adminId]);
    $row = $stmt->fetch();
    if (!$row) {
        return ['ok' => false, 'reason' => 'not_enrolled'];
    }
    if ($row['locked_until'] !== null && strtotime((string) $row['locked_until']) > time()) {
        return ['ok' => false, 'reason' => 'locked'];
    }

    $secret = mfaDecrypt((string) $row['secret_enc']);
    if ($secret === null) {
        serverLog('MFA seed failed to decrypt for admin ' . $adminId, 'ERROR');
        return ['ok' => false, 'reason' => 'seed_unreadable'];
    }

    $step = mfaMatchStep($secret, $code);
    if ($step === null) {
        $attempts = (int) $row['failed_attempts'] + 1;
        $lockFor = $attempts >= MFA_MAX_ATTEMPTS ? dbAt($pdo, 900) : null;
        $pdo->prepare("UPDATE admin_mfa SET failed_attempts = ?, locked_until = ? WHERE admin_id = ?")
            ->execute([$attempts, $lockFor, $adminId]);
        return ['ok' => false, 'reason' => $lockFor !== null ? 'locked' : 'bad_code'];
    }

    // Reject replay of a step already used — a shoulder-surfed code is dead.
    if ($row['last_step'] !== null && (int) $row['last_step'] >= $step) {
        return ['ok' => false, 'reason' => 'code_reused'];
    }

    $newStatus = $completingEnrollment ? 'active' : (string) $row['status'];
    $pdo->prepare(
        "UPDATE admin_mfa SET last_step = ?, failed_attempts = 0, locked_until = NULL,
                              status = ?, enrolled_at = COALESCE(enrolled_at, NOW())
          WHERE admin_id = ?"
    )->execute([$step, $newStatus, $adminId]);

    return ['ok' => true, 'reason' => ''];
}

/**
 * Issue recovery codes. Returned once in plaintext; only hashes are stored.
 * Replaces any unused codes so an old printout stops working.
 */
function mfaIssueRecoveryCodes(PDO $pdo, int $adminId, int $count = 8): array
{
    mfaSchema($pdo);
    $pdo->prepare("DELETE FROM admin_mfa_recovery WHERE admin_id = ? AND used_at IS NULL")->execute([$adminId]);

    $codes = [];
    $insert = $pdo->prepare("INSERT INTO admin_mfa_recovery (admin_id, code_hash) VALUES (?, ?)");
    for ($i = 0; $i < $count; $i++) {
        // 10 hex chars, grouped for legibility on paper.
        $raw = strtoupper(bin2hex(random_bytes(5)));
        $code = substr($raw, 0, 5) . '-' . substr($raw, 5, 5);
        $codes[] = $code;
        $insert->execute([$adminId, password_hash($code, PASSWORD_DEFAULT)]);
    }
    return $codes;
}

/** Consume one recovery code. Single use, checked against every live hash. */
function mfaUseRecoveryCode(PDO $pdo, int $adminId, string $code): bool
{
    mfaSchema($pdo);
    $code = strtoupper(trim($code));
    $stmt = $pdo->prepare("SELECT id, code_hash FROM admin_mfa_recovery WHERE admin_id = ? AND used_at IS NULL");
    $stmt->execute([$adminId]);
    foreach ($stmt->fetchAll() as $row) {
        if (password_verify($code, (string) $row['code_hash'])) {
            $claim = $pdo->prepare("UPDATE admin_mfa_recovery SET used_at = NOW() WHERE id = ? AND used_at IS NULL");
            $claim->execute([$row['id']]);
            if ($claim->rowCount() === 1) {
                // A recovery use also clears any TOTP lockout.
                $pdo->prepare("UPDATE admin_mfa SET failed_attempts = 0, locked_until = NULL WHERE admin_id = ?")
                    ->execute([$adminId]);
                return true;
            }
        }
    }
    return false;
}

/**
 * Disable MFA for an admin. Deliberately NOT called from any password-reset
 * path: resetting a password must not silently remove a second factor.
 */
function mfaDisable(PDO $pdo, int $adminId): void
{
    mfaSchema($pdo);
    $pdo->prepare("DELETE FROM admin_mfa WHERE admin_id = ?")->execute([$adminId]);
    $pdo->prepare("DELETE FROM admin_mfa_recovery WHERE admin_id = ?")->execute([$adminId]);
}

/** Is a completed second factor required for this admin? */
function mfaRequired(PDO $pdo, int $adminId): bool
{
    $status = mfaStatus($pdo, $adminId);
    return $status['enrolled'];
}
