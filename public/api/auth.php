<?php
/**
 * Authentication API — Enterprise Hardened
 * Handles login, logout, token verification, password change
 * Server-side account lockout + token caching
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/utils/admin_mfa.php';
require_once __DIR__ . '/middleware/rate_limit.php';
require_once __DIR__ . '/middleware/cache.php';
require_once __DIR__ . '/utils/admin_schema.php';
require_once __DIR__ . '/utils/cookies.php';

$pdo = getDB();
ensureAdminSchema($pdo);
$method = $_SERVER['REQUEST_METHOD'];

if ($method !== 'POST') {
    logAndError('Only POST method allowed', 405);
}

$data = getInput();
$action = $data['action'] ?? '';

function handleAuthDbError(PDOException $e): void {
    $message = $e->getMessage();
    if ($e->getCode() === '42S02' || stripos($message, 'Base table or view not found') !== false || stripos($message, "doesn't exist") !== false) {
        logAndError('System not initialized. Please run setup first.', 503, 'ERROR');
    }

    serverLog('Auth DB error: ' . $message, 'ERROR');
    logAndError('Authentication service unavailable', 500, 'ERROR');
}

// ─── Login ───
if ($action === 'login') {
    $email = normalizeAdminEmail((string)($data['email'] ?? ''));
    $password = (string)($data['password'] ?? '');

    if (!$email || !$password) {
        logAndError('Email and password required', 400);
    }

    rateLimit('login', 5, 300, $email);

    // Check server-side account lockout
    $lockKey = "account_lock:" . md5($email);
    $lockData = cacheGet($lockKey);
    if ($lockData && !empty($lockData['locked_until']) && $lockData['locked_until'] > time()) {
        $remaining = ceil(($lockData['locked_until'] - time()) / 60);
        logAndError("Account locked. Try again in {$remaining} minutes.", 429);
    }

    try {
        $user = findAdminUserByEmail($pdo, $email);
    } catch (PDOException $e) {
        handleAuthDbError($e);
    }

    if (!$user || !password_verify($password, $user['password_hash'])) {
        serverLog("Failed login attempt for: $email", 'WARNING');

        // Server-side failed attempt tracking
        $failKey = "login_fails:" . md5($email);
        $fails = cacheGet($failKey) ?: ['count' => 0];
        $fails['count']++;

        if ($fails['count'] >= 5) {
            // Lock account for 15 minutes
            cacheSet($lockKey, ['locked_until' => time() + 900, 'email' => $email], 900);
            cacheDelete($failKey);
            serverLog("Account locked after 5 failed attempts: $email", 'WARNING');
            logAndError('Account locked after too many failed attempts. Try again in 15 minutes.', 429);
        }

        cacheSet($failKey, $fails, 900);
        $remaining = 5 - $fails['count'];
        logAndError("Invalid credentials. {$remaining} attempts remaining.", 401);
    }

    if ((int)$user['is_active'] !== 1) {
        serverLog("Inactive admin login blocked: $email", 'WARNING');
        logAndError('Account is inactive. Contact the main admin.', 403);
    }

    // ── Second factor, when this admin has completed enrollment ──────────
    // The password is correct at this point, but no session token is issued
    // until the factor is satisfied. A pending (unproven) enrollment does not
    // gate login, so nobody can lock themselves out mid-setup.
    if (mfaRequired($pdo, (int) $user['id'])) {
        $mfaCode = trim((string) ($data['mfaCode'] ?? ''));
        $recoveryCode = trim((string) ($data['recoveryCode'] ?? ''));

        $secondFactorOk = false;
        if ($recoveryCode !== '') {
            $secondFactorOk = mfaUseRecoveryCode($pdo, (int) $user['id'], $recoveryCode);
            if ($secondFactorOk) {
                serverLog('Admin MFA recovery code used for user id ' . (int) $user['id'], 'WARNING');
            }
        } elseif ($mfaCode !== '') {
            $secondFactorOk = mfaVerify($pdo, (int) $user['id'], $mfaCode)['ok'];
        }

        if (!$secondFactorOk) {
            // Deliberately does not clear the failed-attempt counters: a correct
            // password plus a wrong factor is still a failed login.
            serverLog('Admin MFA challenge failed for user id ' . (int) $user['id'], 'WARNING');
            jsonResponse([
                'success' => false,
                'mfaRequired' => true,
                'error' => ($mfaCode === '' && $recoveryCode === '')
                    ? 'Enter the 6-digit code from your authenticator app.'
                    : 'The code is wrong or has expired. Try again.',
            ], 401);
        }
    }

    // Clear failed attempts and successful-login throttle state
    cacheDelete("login_fails:" . md5($email));
    cacheDelete($lockKey);
    clearRateLimit('login', $email);

    // Generate secure token
    $token = bin2hex(random_bytes(32));
    $expiry = date('Y-m-d H:i:s', time() + IM_ADMIN_SESSION_SECONDS); // max 5h continuous, then auto-logout

    // Store token
    $tokenData = json_encode([
        'token' => $token,
        'userId' => (int)$user['id'],
        'role' => $user['role'],
        'email' => $user['email'],
        'name' => $user['name'],
        'expiry' => $expiry,
    ]);
    $stmt = $pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = ?");
    $stmt->execute(["auth_token_$token", $tokenData, $tokenData]);

    // Cache token for fast verification (never past the 5h session cap)
    cacheSet("auth:token:$token", [
        'valid' => true,
        'userId' => (int)$user['id'],
        'role' => $user['role'],
        'email' => $user['email'],
        'name' => $user['name'],
        'expiry' => $expiry,
    ], IM_ADMIN_SESSION_SECONDS);

    // Clean expired tokens (housekeeping). Compared with PHP's clock, which wrote the expiry: the
    // database runs on Dhaka time, six hours ahead, so NOW() deleted every session at each
    // sign-in, the new one too. A password change then answered "Session expired" and could not
    // find the other devices to sign out.
    try {
        $pdo->prepare("DELETE FROM site_settings WHERE setting_key LIKE 'auth\\_token\\_%' AND JSON_UNQUOTE(JSON_EXTRACT(setting_value, '$.expiry')) < ?")
            ->execute([date('Y-m-d H:i:s')]);
    } catch (PDOException $e) { /* JSON functions may not be available */ }

    // C1: also set httpOnly session cookie + CSRF cookie (dual-mode; JSON token kept for rollout)
    setAdminAuthCookie($token);

    serverLog("Admin login: $email");
    // C1 stage 3: token is delivered only via the httpOnly cookie, no longer in JSON.
    jsonResponse([
        'success' => true,
        'user' => ['id' => (int)$user['id'], 'email' => $user['email'], 'name' => $user['name'], 'role' => $user['role']], 'expiresAt' => strtotime($expiry) * 1000,
    ]);
}

// ─── Verify Token ───
if ($action === 'verify') {
    $token = $data['token'] ?? '';
    if (!$token) $token = getCookieToken(IM_ADMIN_COOKIE); // C1: cookie fallback
    if (!$token || strlen($token) !== 64) jsonResponse(['valid' => false], 401);

    // Check cache first
    $cached = cacheGet("auth:token:$token");
    $cacheExpiry = is_array($cached) ? strtotime((string) ($cached['expiry'] ?? '')) : false;
    // Cache hit only while unexpired and inside the 5h cap; a legacy cached
    // session with >5h left must fall through to the DB so it gets clamped.
    if ($cached !== null && (!empty($cached['valid']) ? ($cacheExpiry && $cacheExpiry > time() && $cacheExpiry - time() <= IM_ADMIN_SESSION_SECONDS) : true)) {
        if (!empty($cached['valid'])) markStaffBrowser();
        jsonResponse([
            'valid' => $cached['valid'],
            'expiresAt' => $cacheExpiry ? $cacheExpiry * 1000 : null,
            'userId' => $cached['userId'] ?? null,
            'role' => $cached['role'] ?? 'admin',
            'email' => $cached['email'] ?? null,
            'name' => $cached['name'] ?? null,
        ]);
    }

    try {
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = ?");
        $stmt->execute(["auth_token_$token"]);
        $row = $stmt->fetch();
    } catch (PDOException $e) {
        handleAuthDbError($e);
    }

    if (!$row) {
        cacheSet("auth:token:$token", ['valid' => false], 300);
        jsonResponse(['valid' => false], 401);
    }

    $tokenData = json_decode($row['setting_value'], true);
    if (strtotime($tokenData['expiry']) < time()) {
        $pdo->prepare("DELETE FROM site_settings WHERE setting_key = ?")->execute(["auth_token_$token"]);
        cacheDelete("auth:token:$token");
        jsonResponse(['valid' => false, 'error' => 'Token expired'], 401);
    }

    $userStmt = $pdo->prepare("SELECT au.id, au.email, au.name, COALESCE(au.is_active, 1) AS is_active, COALESCE(aur.role, 'admin') AS role
        FROM admin_users au
        LEFT JOIN admin_user_roles aur ON aur.user_id = au.id
        WHERE au.id = ?");
    $userStmt->execute([(int)($tokenData['userId'] ?? 0)]);
    $user = $userStmt->fetch();

    if (!$user || (int)$user['is_active'] !== 1) {
        $pdo->prepare("DELETE FROM site_settings WHERE setting_key = ?")->execute(["auth_token_$token"]);
        cacheDelete("auth:token:$token");
        jsonResponse(['valid' => false, 'error' => 'Account unavailable'], 401);
    }

    $tokenData['expiry'] = renewAdminSessionIfNeeded($pdo, $token, $tokenData);
    // Cache valid result
    $ttl = min(IM_ADMIN_SESSION_SECONDS, strtotime($tokenData['expiry']) - time());
    cacheSet("auth:token:$token", [
        'valid' => true,
        'userId' => (int)$user['id'],
        'role' => $user['role'],
        'email' => $user['email'],
        'name' => $user['name'],
        'expiry' => $tokenData['expiry'],
    ], $ttl);
    markStaffBrowser();
    jsonResponse(['valid' => true, 'userId' => (int)$user['id'], 'role' => $user['role'], 'email' => $user['email'], 'name' => $user['name'], 'expiresAt' => strtotime($tokenData['expiry']) * 1000]);
}

// ─── Change Password ───
if ($action === 'change_password') {
    $token = $data['token'] ?? '';
    if (!$token) $token = getCookieToken(IM_ADMIN_COOKIE); // C1: cookie fallback
    $currentPassword = $data['currentPassword'] ?? $data['current_password'] ?? '';
    $newPassword = $data['newPassword'] ?? $data['new_password'] ?? '';

    if (!$token || strlen($token) !== 64) {
        logAndError('Invalid or missing authentication token. Please re-login.', 401);
    }

    if (!$currentPassword) {
        logAndError('Current password is required', 400);
    }

    if (strlen($newPassword) < 8) {
        logAndError('New password must be at least 8 characters', 400);
    }
    
    // Password strength validation
    if (!preg_match('/[A-Za-z]/', $newPassword) || !preg_match('/[0-9]/', $newPassword)) {
        logAndError('Password must contain both letters and numbers', 400);
    }

    // Verify token
    try {
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = ?");
        $stmt->execute(["auth_token_$token"]);
        $row = $stmt->fetch();
    } catch (PDOException $e) {
        handleAuthDbError($e);
    }
    if (!$row) logAndError('Session expired. Please login again.', 401);

    $tokenData = json_decode($row['setting_value'], true);
    if (!$tokenData || strtotime($tokenData['expiry']) < time()) logAndError('Session expired. Please login again.', 401);
    $userId = (int)($tokenData['userId'] ?? 0);

    if ($userId <= 0) {
        logAndError('Invalid session data. Please login again.', 401);
    }

    // Verify current password
    try {
        $stmt = $pdo->prepare("SELECT id, password_hash, COALESCE(is_active, 1) AS is_active FROM admin_users WHERE id = ?");
        $stmt->execute([$userId]);
        $user = $stmt->fetch();
    } catch (PDOException $e) {
        handleAuthDbError($e);
    }

    if (!$user) {
        logAndError('Admin account not found', 404);
    }

    if ((int)$user['is_active'] !== 1) {
        logAndError('Account is inactive', 403);
    }

    // Check password_hash column exists and is not empty
    $storedHash = $user['password_hash'] ?? '';
    if (empty($storedHash)) {
        serverLog("Password change failed: password_hash is empty for user ID {$userId}. DB schema may need migration.", 'ERROR');
        logAndError('Account password data is corrupted. Please contact admin or run setup again.', 500);
    }

    if (!password_verify($currentPassword, $storedHash)) {
        serverLog("Password change failed: wrong current password for user ID {$userId}", 'WARNING');
        logAndError('Current password is incorrect', 400);
    }

    try {
        $newHash = password_hash($newPassword, PASSWORD_BCRYPT, ['cost' => 12]);
        $pdo->prepare("UPDATE admin_users SET password_hash = ? WHERE id = ?")->execute([$newHash, $userId]);
    } catch (PDOException $e) {
        serverLog("Password update DB error: " . $e->getMessage(), 'ERROR');
        logAndError('Failed to update password. Please try again.', 500);
    }

    // Whoever else is signed in with this account has to enter the new password.
    $ended = revokeAdminSessions($pdo, $userId, $token);
    serverLog("Password changed successfully for user ID: $userId ($ended other sessions ended)");
    jsonResponse(['success' => true, 'message' => 'Password updated successfully', 'sessionsEnded' => $ended]);
}

// ─── Logout ───
if ($action === 'logout') {
    $token = $data['token'] ?? '';
    if (!$token) $token = getCookieToken(IM_ADMIN_COOKIE); // C1: cookie fallback
    if ($token) {
        $pdo->prepare("DELETE FROM site_settings WHERE setting_key = ?")->execute(["auth_token_$token"]);
        cacheDelete("auth:token:$token");
        serverLog("Admin logout");
    }
    clearAdminAuthCookie(); // C1: clear session + CSRF cookies
    jsonResponse(['success' => true]);
}

logAndError('Invalid action', 400);
