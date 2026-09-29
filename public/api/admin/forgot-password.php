<?php
/**
 * Admin Forgot Password API
 * POST: Send reset code + link to admin email via SMTP
 * Rate limited: 3 requests per hour per IP
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/rate_limit.php';
require_once __DIR__ . '/../utils/reset_tokens.php';
require_once __DIR__ . '/../utils/admin_schema.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    jsonResponse(['error' => 'Method not allowed'], 405);
}

rateLimit('forgot_password', 3, 3600); // 3 per hour

$data = getInput();
$email = normalizeAdminEmail((string)($data['email'] ?? ''));

if (!$email || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    jsonResponse(['error' => 'Valid email is required'], 400);
}

$pdo = getDB();
ensureAdminSchema($pdo);

// Create password_resets table if not exists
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

try {
    $pdo->exec("ALTER TABLE admin_password_resets MODIFY COLUMN reset_code VARCHAR(255) NOT NULL");
} catch (PDOException $e) {
    serverLog('Reset code column migration skipped: ' . $e->getMessage(), 'INFO');
}

// Check if admin exists
$user = findAdminUserByEmail($pdo, $email);

// SECURITY: Always return success to prevent email enumeration
if (!$user || (int)$user['is_active'] !== 1) {
    serverLog("Password reset attempted for unknown/inactive email: $email", 'INFO');
    jsonResponse(['success' => true, 'message' => 'If the email exists, a reset code has been sent.']);
}

$email = normalizeAdminEmail((string)($user['email'] ?? $email));

// Generate secure token and OTP
$resetToken = bin2hex(random_bytes(32)); // 64 chars
$resetCode = str_pad(random_int(100000, 999999), 6, '0', STR_PAD_LEFT);
$expiresAt = date('Y-m-d H:i:s', strtotime('+15 minutes'));

// Store hashed code (security)
$hashedCode = password_hash($resetCode, PASSWORD_DEFAULT);

// Build reset link
// Never build a reset link from the incoming Host header, and never hardcode
// the admin path — it is ADMIN_LOGIN_PATH in the private .env now.
$domain = resetAppUrl();
$adminBase = rtrim((string) envGet('ADMIN_LOGIN_PATH', ''), '/');
$resetLink = ($domain !== '' && $adminBase !== '')
    ? $domain . $adminBase . '/reset-password?token=' . rawurlencode($resetToken)
    : '';

// Build email
$siteName = defined('SMTP_FROM_NAME') ? SMTP_FROM_NAME : 'iMegaMart';
$safeName = htmlspecialchars((string)($user['name'] ?? 'Admin'), ENT_QUOTES | ENT_HTML5, 'UTF-8');
$safeSiteName = htmlspecialchars((string)$siteName, ENT_QUOTES | ENT_HTML5, 'UTF-8');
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
        
        <div style='text-align: center; margin: 20px 0;'>
            <p style='color: #666; font-size: 13px; margin-bottom: 10px;'>Or click the button below:</p>
            <a href='{$resetLink}' style='display: inline-block; background: #dc2626; color: #fff; padding: 12px 30px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 14px;'>Reset Password</a>
        </div>
        
        <hr style='border: none; border-top: 1px solid #eee; margin: 25px 0;'>
        
        <p style='color: #999; font-size: 12px; text-align: center;'>⏱️ This code expires in <strong>15 minutes</strong>.</p>
        <p style='color: #999; font-size: 11px; text-align: center;'>If you didn't request this, ignore this email. Your password will remain unchanged.</p>
    </div>
</body>
</html>";

// Send via SMTP mailer (falls back to PHP mail() if SMTP not configured)
require_once __DIR__ . '/../utils/mailer.php';
$fromEmail = defined('SMTP_FROM_EMAIL') && SMTP_FROM_EMAIL ? SMTP_FROM_EMAIL : ('forgotpass@' . (parse_url($domain, PHP_URL_HOST) ?: 'immbd.com'));

try {
    $pdo->beginTransaction();

    // Invalidate previous tokens for this email only after the admin is confirmed.
    markAdminPasswordResetsUsedByEmail($pdo, $email);

    $stmt = $pdo->prepare("INSERT INTO admin_password_resets (email, reset_token, reset_code, expires_at) VALUES (?, ?, ?, ?)");
    // Store the SHA-256, never the token itself.
    $stmt->execute([$email, resetHashToken($resetToken), $hashedCode, $expiresAt]);

    $mailSent = sendEmail($email, "Password Reset Code - {$siteName}", $htmlBody, $fromEmail, $siteName);

    if (!$mailSent) {
        $pdo->rollBack();
        serverLog("Password reset email failed for: {$email}", 'ERROR');
        jsonResponse(['success' => false, 'error' => 'Reset code email could not be sent right now. Please try again in a few minutes.'], 500);
    }

    $pdo->commit();
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }

    serverLog('Admin forgot password failed: ' . $e->getMessage(), 'ERROR');
    jsonResponse(['success' => false, 'error' => 'Unable to process reset request right now. Please try again shortly.'], 500);
}

serverLog("Password reset email delivered to: {$email}", 'INFO');

serverLog("Password reset requested for: {$email}, token generated", 'INFO');
jsonResponse(['success' => true, 'message' => 'Reset code sent to your email.']);
