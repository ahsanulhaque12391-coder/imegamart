<?php
/**
 * Verify Reset Token or OTP Code
 * POST: { token: string } OR { email: string, code: string }
 * Returns: { success: true, resetToken: string }
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../utils/reset_tokens.php';
require_once __DIR__ . '/../middleware/rate_limit.php';
require_once __DIR__ . '/../utils/admin_schema.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    jsonResponse(['error' => 'Method not allowed'], 405);
}

rateLimit('verify_reset', 10, 300); // 10 attempts per 5 minutes

$data = getInput();
$pdo = getDB();
ensureAdminSchema($pdo);

// ── Method 1: Verify by token (from reset link) ──
if (!empty($data['token']) || !empty($data['resetToken'])) {
    $token = sanitize((string)($data['token'] ?? $data['resetToken']), 128);
    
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
        'message' => 'Token verified. You can now set a new password.'
    ]);
}

// ── Method 2: Verify by email + OTP code ──
$email = normalizeAdminEmail((string)($data['email'] ?? ''));
$code = trim((string)($data['code'] ?? ''));

if (!$email || !$code) {
    jsonResponse(['error' => 'Email and code are required'], 400);
}

// Get latest unused reset for this email
$stmt = $pdo->prepare("SELECT * FROM admin_password_resets WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) AND used = 0 ORDER BY created_at DESC LIMIT 1");
$stmt->execute([$email]);
$reset = $stmt->fetch();

if (!$reset) {
    jsonResponse(['error' => 'No active reset code found. Please request a new one.'], 400);
}

// Check expiry
if (strtotime($reset['expires_at']) < time()) {
    $pdo->prepare("UPDATE admin_password_resets SET used = 1 WHERE id = ?")->execute([$reset['id']]);
    jsonResponse(['error' => 'Code expired. Please request a new one.'], 400);
}

// Check max attempts (5)
if ((int)$reset['attempts'] >= 5) {
    $pdo->prepare("UPDATE admin_password_resets SET used = 1 WHERE id = ?")->execute([$reset['id']]);
    jsonResponse(['error' => 'Too many incorrect attempts. Please request a new code.'], 400);
}

// Verify OTP (hashed)
if (!password_verify($code, $reset['reset_code'])) {
    $pdo->prepare("UPDATE admin_password_resets SET attempts = attempts + 1 WHERE id = ?")->execute([$reset['id']]);
    $remaining = 5 - ((int)$reset['attempts'] + 1);
    jsonResponse(['error' => "Invalid code. {$remaining} attempts remaining."], 400);
}

/**
 * Hand back a token the next step will accept.
 *
 * reset-password.php only takes a plaintext resetToken, and this file's own
 * contract promises one. The code path never returned it: the emailed token
 * cannot be recovered here (only its SHA-256 is stored) and returning that
 * hash would publish a verifier. So the correct code earns a FRESH token,
 * bound to this same row and returned exactly once.
 *
 * Without this the flow dead-ended: the browser checks `success && resetToken`,
 * got success with no token, and fell through to its generic "Invalid code" —
 * telling the admin their correct code was wrong.
 *
 * Replacing reset_token also retires the link that was emailed. Proving the
 * code is the same act as spending the link; both must not stay usable.
 * expires_at is untouched, so the original 15-minute window still applies.
 */
$freshToken = bin2hex(random_bytes(32));
$bind = $pdo->prepare('UPDATE admin_password_resets SET reset_token = ? WHERE id = ? AND used = 0');
$bind->execute([resetHashToken($freshToken), $reset['id']]);

if ($bind->rowCount() !== 1) {
    // Someone spent this row between the check above and here.
    jsonResponse(['error' => 'This code has already been used. Please request a new one.'], 400);
}

serverLog("Reset code verified for: {$email}", 'INFO');

jsonResponse([
    'success' => true,
    'verified' => true,
    'resetToken' => $freshToken,
    'message' => 'Code verified. You can now set a new password.'
]);
