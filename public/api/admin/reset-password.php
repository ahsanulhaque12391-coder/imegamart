<?php
/**
 * Reset Password with verified token — Hardened
 * POST: { resetToken: string, newPassword: string }
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../utils/reset_tokens.php';
require_once __DIR__ . '/../middleware/rate_limit.php';
require_once __DIR__ . '/../middleware/cache.php';
require_once __DIR__ . '/../utils/admin_schema.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    jsonResponse(['error' => 'Method not allowed'], 405);
}

rateLimit('reset_password', 5, 300);

$data = getInput();
$resetToken = trim((string)($data['resetToken'] ?? $data['token'] ?? ''));
$newPassword = (string)($data['newPassword'] ?? $data['password'] ?? '');

if (!$resetToken || strlen($resetToken) > 128) {
    jsonResponse(['error' => 'Invalid reset token'], 400);
}

if (strlen($newPassword) < 8) {
    jsonResponse(['error' => 'Password must be at least 8 characters'], 400);
}

// Password strength check
if (!preg_match('/[A-Za-z]/', $newPassword) || !preg_match('/[0-9]/', $newPassword)) {
    jsonResponse(['error' => 'Password must contain both letters and numbers'], 400);
}

$pdo = getDB();
ensureAdminSchema($pdo);

// Find valid token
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

// Claim the challenge atomically: two concurrent requests carrying the same
// token must not both proceed to change a password.
$claim = $pdo->prepare("UPDATE admin_password_resets SET used = 1 WHERE id = ? AND used = 0");
$claim->execute([$reset['id']]);
if ($claim->rowCount() !== 1) {
    jsonResponse(['error' => 'Invalid or already used reset token'], 400);
}

// Find admin user
$user = findAdminUserByEmail($pdo, (string)($reset['email'] ?? ''));

if (!$user) {
    jsonResponse(['error' => 'Admin account not found'], 400);
}

if ((int)$user['is_active'] !== 1) {
    jsonResponse(['error' => 'This admin account is inactive. Contact the main admin.'], 403);
}

// Update password with stronger hashing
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

    serverLog('Admin reset password failed: ' . $e->getMessage(), 'ERROR');
    jsonResponse(['error' => 'Unable to reset password right now. Please try again shortly.'], 500);
}

// Invalidate active sessions (force re-login) — only for this user's tokens
try {
    // Find and delete only this user's tokens
    $tokens = $pdo->query("SELECT setting_key, setting_value FROM site_settings WHERE setting_key LIKE 'auth_token_%'")->fetchAll();
    foreach ($tokens as $t) {
        $td = json_decode($t['setting_value'], true);
        if ($td && isset($td['userId']) && $td['userId'] == $user['id']) {
            $pdo->prepare("DELETE FROM site_settings WHERE setting_key = ?")->execute([$t['setting_key']]);
            $tokenKey = substr($t['setting_key'], strlen('auth_token_'));
            if ($tokenKey) {
                cacheDelete("auth:token:$tokenKey");
            }
        }
    }
} catch (\Exception $e) { /* cleanup is best-effort */ }

// Clean up old reset records (older than 24h)
try {
    $pdo->exec("DELETE FROM admin_password_resets WHERE created_at < DATE_SUB(NOW(), INTERVAL 24 HOUR)");
} catch (\Exception $e) {}

serverLog("Password reset completed for: {$reset['email']} (User ID: {$user['id']})", 'INFO');

jsonResponse(['success' => true, 'message' => 'Password reset successfully. Please login with your new password.']);