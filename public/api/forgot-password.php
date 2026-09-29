<?php
/**
 * Legacy Password Reset API Compatibility Layer
 * Supports both the old action-based payloads and the newer admin reset flow.
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/rate_limit.php';
require_once __DIR__ . '/utils/reset_tokens.php';
require_once __DIR__ . '/utils/client_ip.php';
require_once __DIR__ . '/middleware/cache.php';
require_once __DIR__ . '/utils/admin_schema.php';
require_once __DIR__ . '/utils/mailer.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    jsonResponse(['error' => 'Invalid request'], 400);
}

$pdo = getDB();
ensureAdminSchema($pdo);

try {
    $pdo->exec("CREATE TABLE IF NOT EXISTS admin_password_resets (
        id INT AUTO_INCREMENT PRIMARY KEY,
        email VARCHAR(255) NOT NULL,
        reset_token VARCHAR(128) NOT NULL,
        reset_code VARCHAR(255) NOT NULL,
        expires_at DATETIME NOT NULL,
        attempts INT DEFAULT 0,
        used TINYINT(1) DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_token (reset_token),
        INDEX idx_email (email),
        INDEX idx_expires (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
} catch (PDOException $e) {
    serverLog('Legacy forgot-password table ensure failed: ' . $e->getMessage(), 'ERROR');
}

try {
    $pdo->exec("ALTER TABLE admin_password_resets MODIFY COLUMN reset_code VARCHAR(255) NOT NULL");
} catch (PDOException $e) {
    serverLog('Legacy forgot-password column migration skipped: ' . $e->getMessage(), 'INFO');
}

function getActiveAdminByEmail(PDO $pdo, string $email): ?array {
    $user = findAdminUserByEmail($pdo, $email);

    if (!$user || (int)$user['is_active'] !== 1) {
        return null;
    }

    return $user;
}

function invalidateAdminSessions(PDO $pdo, int $userId): void {
    try {
        $tokens = $pdo->query("SELECT setting_key, setting_value FROM site_settings WHERE setting_key LIKE 'auth_token_%'")->fetchAll();
        foreach ($tokens as $token) {
            $tokenData = json_decode($token['setting_value'], true);
            if ($tokenData && isset($tokenData['userId']) && (int)$tokenData['userId'] === $userId) {
                $pdo->prepare("DELETE FROM site_settings WHERE setting_key = ?")->execute([$token['setting_key']]);
                $rawToken = substr($token['setting_key'], strlen('auth_token_'));
                if ($rawToken) {
                    cacheDelete("auth:token:$rawToken");
                }
            }
        }
    } catch (Throwable $e) {
        serverLog('Legacy forgot-password token cleanup failed: ' . $e->getMessage(), 'ERROR');
    }
}

$data = getInput();
$action = strtolower(trim((string)($data['action'] ?? '')));

if ($action === '') {
    if (!empty($data['newPassword']) || !empty($data['password']) || !empty($data['resetToken']) || !empty($data['token'])) {
        $action = 'reset_password';
    } elseif (!empty($data['code'])) {
        $action = 'verify_code';
    } else {
        $action = 'send_code';
    }
}

if ($action === 'send_code') {
    rateLimit('reset_code', 3, 300);

    $email = normalizeAdminEmail((string)($data['email'] ?? ''));
    if (!$email || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        jsonResponse(['error' => 'Valid email is required'], 400);
    }

    $user = getActiveAdminByEmail($pdo, $email);
    if (!$user) {
        // Same reply and comparable work as the success path, so neither the
        // body nor the timing reveals whether the account exists.
        resetDummyWork();
        jsonResponse(['success' => true, 'message' => 'If this email is registered, a reset code has been sent.']);
    }

    $resetToken = bin2hex(random_bytes(32));
    $resetCode = str_pad((string)random_int(100000, 999999), 6, '0', STR_PAD_LEFT);
    $expiresAt = date('Y-m-d H:i:s', strtotime('+15 minutes'));
    $hashedCode = password_hash($resetCode, PASSWORD_DEFAULT);

    // The link base must NEVER come from the incoming Host header: an attacker
    // who controls it can mail a victim a reset link pointing at their own
    // server. resetAppUrl() uses APP_URL/SITE_DOMAIN and returns '' if neither
    // is a trusted https:// value, in which case we send a code-only email.
    $domain = resetAppUrl();
    // The admin entry path lives in ADMIN_LOGIN_PATH now, so it is resolved at
    // request time rather than hardcoded (the old literal was also stale).
    $adminBase = rtrim((string) envGet('ADMIN_LOGIN_PATH', ''), '/');
    $resetLink = ($domain !== '' && $adminBase !== '')
        ? $domain . $adminBase . '/reset-password?token=' . rawurlencode($resetToken)
        : '';
    $siteName = defined('SMTP_FROM_NAME') ? SMTP_FROM_NAME : 'iMegaMart';
    $safeName = htmlspecialchars((string)($user['name'] ?? 'Admin'), ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $safeSiteName = htmlspecialchars((string)$siteName, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $linkBlock = $resetLink === '' ? '' : (
        "<div style='text-align: center; margin: 20px 0;'>"
        . "<p style='color: #666; font-size: 13px; margin-bottom: 10px;'>Or click the button below:</p>"
        . "<a href='" . htmlspecialchars($resetLink, ENT_QUOTES, 'UTF-8') . "' style='display: inline-block; background: #dc2626; color: #fff; padding: 12px 30px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 14px;'>Reset Password</a>"
        . "</div>"
    );

    $htmlBody = "
    <html>
    <body style='font-family: Arial, sans-serif; background: #f4f4f4; padding: 20px; margin: 0;'>
        <div style='max-width: 500px; margin: 0 auto; background: #fff; border-radius: 12px; padding: 30px; box-shadow: 0 2px 15px rgba(0,0,0,0.1);'>
            <div style='text-align: center; margin-bottom: 25px;'>
                <h2 style='color: #dc2626; margin: 0;'>🔐 Password Reset</h2>
                <p style='color: #888; font-size: 14px; margin-top: 5px;'>{$safeSiteName} Admin Panel</p>
            </div>
            <p style='color: #333; font-size: 15px;'>Hello <strong>{$safeName}</strong>,</p>
            <p style='color: #555; font-size: 14px;'>A password reset was requested for your admin account. Use either method below:</p>
            <div style='text-align: center; margin: 25px 0;'>
                <p style='color: #666; font-size: 13px; margin-bottom: 8px;'>Your 6-digit reset code:</p>
                <span style='font-size: 32px; font-weight: bold; letter-spacing: 8px; background: #fef2f2; padding: 15px 30px; border-radius: 10px; color: #dc2626; display: inline-block; border: 2px dashed #fca5a5;'>{$resetCode}</span>
            </div>
            {$linkBlock}
            <hr style='border: none; border-top: 1px solid #eee; margin: 25px 0;'>
            <p style='color: #999; font-size: 12px; text-align: center;'>⏱️ This code expires in <strong>15 minutes</strong>.</p>
            <p style='color: #999; font-size: 11px; text-align: center;'>If you didn't request this, ignore this email. Your password will remain unchanged.</p>
        </div>
    </body>
    </html>";

    $fromEmail = defined('SMTP_FROM_EMAIL') && SMTP_FROM_EMAIL ? SMTP_FROM_EMAIL : ('forgotpass@' . (parse_url($domain, PHP_URL_HOST) ?: 'immbd.com'));

    try {
        $pdo->beginTransaction();
        markAdminPasswordResetsUsedByEmail($pdo, $email);
        // Store the SHA-256 of the token, never the token. A database read must
        // not hand over live reset links.
        $stmt = $pdo->prepare("INSERT INTO admin_password_resets (email, reset_token, reset_code, expires_at) VALUES (?, ?, ?, ?)");
        $stmt->execute([$email, resetHashToken($resetToken), $hashedCode, $expiresAt]);

        if (!sendEmail($email, "Password Reset Code - {$siteName}", $htmlBody, $fromEmail, $siteName)) {
            $pdo->rollBack();
            serverLog("Legacy password reset email failed for: {$email}", 'ERROR');
            jsonResponse(['success' => false, 'error' => 'Reset code email could not be sent right now. Please try again in a few minutes.'], 500);
        }

        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        serverLog('Legacy forgot-password send failed: ' . $e->getMessage(), 'ERROR');
        jsonResponse(['success' => false, 'error' => 'Unable to process reset request right now. Please try again shortly.'], 500);
    }

    serverLog("Legacy password reset email delivered to: {$email}", 'INFO');
    jsonResponse(['success' => true, 'message' => 'Reset code sent to your email.']);
}

if ($action === 'verify_code') {
    rateLimit('verify_code', 5, 300);

    $token = sanitize((string)($data['token'] ?? $data['resetToken'] ?? ''), 128);
    if ($token !== '') {
        $stmt = $pdo->prepare("SELECT * FROM admin_password_resets WHERE reset_token = ? AND used = 0");
        $stmt->execute([resetHashToken($token)]);
        $reset = $stmt->fetch();

        if (!$reset) {
            jsonResponse(['error' => 'Invalid or expired reset token'], 400);
        }

        if (strtotime($reset['expires_at']) < time()) {
            $pdo->prepare("UPDATE admin_password_resets SET used = 1 WHERE id = ?")->execute([$reset['id']]);
            jsonResponse(['error' => 'Reset token has expired. Please request a new one.'], 400);
        }

        jsonResponse([
            'success' => true,
            'resetToken' => $token,
            'email' => $reset['email'],
            'message' => 'Token verified. You can now set a new password.',
        ]);
    }

    $email = normalizeAdminEmail((string)($data['email'] ?? ''));
    $code = trim((string)($data['code'] ?? ''));

    if (!$email || !$code) {
        jsonResponse(['error' => 'Email and code are required'], 400);
    }

    $stmt = $pdo->prepare("SELECT * FROM admin_password_resets WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) AND used = 0 ORDER BY created_at DESC LIMIT 1");
    $stmt->execute([$email]);
    $reset = $stmt->fetch();

    if (!$reset) {
        jsonResponse(['error' => 'No active reset code found. Please request a new one.'], 400);
    }

    if (strtotime($reset['expires_at']) < time()) {
        $pdo->prepare("UPDATE admin_password_resets SET used = 1 WHERE id = ?")->execute([$reset['id']]);
        jsonResponse(['error' => 'Code expired. Please request a new one.'], 400);
    }

    if ((int)$reset['attempts'] >= 5) {
        $pdo->prepare("UPDATE admin_password_resets SET used = 1 WHERE id = ?")->execute([$reset['id']]);
        jsonResponse(['error' => 'Too many incorrect attempts. Please request a new code.'], 400);
    }

    if (!password_verify($code, $reset['reset_code'])) {
        $pdo->prepare("UPDATE admin_password_resets SET attempts = attempts + 1 WHERE id = ?")->execute([$reset['id']]);
        $remaining = 5 - ((int)$reset['attempts'] + 1);
        jsonResponse(['error' => "Invalid code. {$remaining} attempts remaining."], 400);
    }

    serverLog("Legacy reset code verified for: {$email}", 'INFO');
    // Do NOT echo the stored verifier. The caller proves the code again at
    // reset time, so nothing secret needs to travel back here.
    jsonResponse(['success' => true, 'verified' => true, 'message' => 'Code verified. You can now set a new password.']);
}

if ($action === 'reset_password') {
    rateLimit('reset_password', 5, 300);

    $resetToken = trim((string)($data['resetToken'] ?? $data['token'] ?? ''));
    $newPassword = (string)($data['newPassword'] ?? $data['password'] ?? '');

    if (!$resetToken || strlen($resetToken) > 128) {
        jsonResponse(['error' => 'Invalid reset token'], 400);
    }

    if (strlen($newPassword) < 8) {
        jsonResponse(['error' => 'Password must be at least 8 characters'], 400);
    }

    if (!preg_match('/[A-Za-z]/', $newPassword) || !preg_match('/[0-9]/', $newPassword)) {
        jsonResponse(['error' => 'Password must contain both letters and numbers'], 400);
    }

    // Look up by hash — the raw token is never stored.
    $stmt = $pdo->prepare("SELECT * FROM admin_password_resets WHERE reset_token = ? AND used = 0");
    $stmt->execute([resetHashToken($resetToken)]);
    $reset = $stmt->fetch();

    if (!$reset) {
        jsonResponse(['error' => 'Invalid or already used reset token'], 400);
    }

    if (strtotime($reset['expires_at']) < time()) {
        $pdo->prepare("UPDATE admin_password_resets SET used = 1 WHERE id = ?")->execute([$reset['id']]);
        jsonResponse(['error' => 'Reset token has expired. Please start over.'], 400);
    }

    // Claim the challenge atomically. Two concurrent requests with the same
    // token must not both go on to change a password.
    $claim = $pdo->prepare("UPDATE admin_password_resets SET used = 1 WHERE id = ? AND used = 0");
    $claim->execute([$reset['id']]);
    if ($claim->rowCount() !== 1) {
        jsonResponse(['error' => 'Invalid or already used reset token'], 400);
    }

    $user = getActiveAdminByEmail($pdo, $reset['email']);
    if (!$user) {
        jsonResponse(['error' => 'Admin account not found or inactive'], 400);
    }

    try {
        $pdo->beginTransaction();
        $newHash = password_hash($newPassword, PASSWORD_BCRYPT, ['cost' => 12]);
        $pdo->prepare("UPDATE admin_users SET password_hash = ? WHERE id = ?")->execute([$newHash, $user['id']]);
        markAdminPasswordResetsUsedByEmail($pdo, (string)($reset['email'] ?? ''));
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        serverLog('Legacy reset password failed: ' . $e->getMessage(), 'ERROR');
        jsonResponse(['error' => 'Unable to reset password right now. Please try again shortly.'], 500);
    }

    invalidateAdminSessions($pdo, (int)$user['id']);

    try {
        $pdo->exec("DELETE FROM admin_password_resets WHERE created_at < DATE_SUB(NOW(), INTERVAL 24 HOUR)");
    } catch (Throwable $e) {
        serverLog('Legacy reset cleanup skipped: ' . $e->getMessage(), 'INFO');
    }

    serverLog("Legacy password reset completed for: {$reset['email']} (User ID: {$user['id']})", 'INFO');
    jsonResponse(['success' => true, 'message' => 'Password reset successfully.']);
}

jsonResponse(['error' => 'Invalid action'], 400);
