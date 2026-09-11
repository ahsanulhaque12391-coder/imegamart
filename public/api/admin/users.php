<?php
/**
 * Admin Users & Roles API
 * GET: list admin users
 * POST: create admin/moderator/viewer user
 * PUT: update user role, email, active status, optional password
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/auth.php';
require_once __DIR__ . '/../middleware/cache.php';
require_once __DIR__ . '/../utils/admin_schema.php';

$pdo = getDB();
ensureAdminSchema($pdo);
$method = $_SERVER['REQUEST_METHOD'];
$data = in_array($method, ['POST', 'PUT'], true) ? getInput() : [];
$action = strtolower(trim((string)($data['action'] ?? '')));
$effectiveMethod = $method;

if ($method === 'POST') {
    $methodOverride = strtoupper(trim((string)($data['_method'] ?? $data['method'] ?? '')));
    if ($methodOverride === 'PUT' || in_array($action, ['update', 'edit', 'save'], true) || ((int)($data['id'] ?? 0) > 0 && $action !== 'create')) {
        $effectiveMethod = 'PUT';
    }
}

$authUser = requireAdminUser(['admin']);

function validateAdminRole(string $role): string {
    $role = strtolower(trim($role));
    if (!in_array($role, ['admin', 'moderator', 'viewer'], true)) {
        jsonResponse(['success' => false, 'error' => 'Invalid role selected'], 400);
    }
    return $role;
}

function validateAdminPassword(string $password): void {
    if (strlen($password) < 8) {
        jsonResponse(['success' => false, 'error' => 'Password must be at least 8 characters'], 400);
    }

    if (!preg_match('/[A-Za-z]/', $password) || !preg_match('/[0-9]/', $password)) {
        jsonResponse(['success' => false, 'error' => 'Password must contain both letters and numbers'], 400);
    }
}

function revokeAdminUserTokens(PDO $pdo, int $userId): void {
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
    } catch (PDOException $e) {
        serverLog('Admin token revoke failed: ' . $e->getMessage(), 'ERROR');
    }
}

if ($effectiveMethod === 'GET') {
    $stmt = $pdo->query("SELECT au.id, au.name, au.email, COALESCE(au.is_active, 1) AS is_active, au.created_at, COALESCE(aur.role, 'admin') AS role
        FROM admin_users au
        LEFT JOIN admin_user_roles aur ON aur.user_id = au.id
        ORDER BY au.created_at DESC, au.id DESC");

    jsonResponse(['success' => true, 'users' => $stmt->fetchAll()]);
}

if ($effectiveMethod === 'POST') {
    $name = sanitize($data['name'] ?? 'Admin User', 200);
    $email = normalizeAdminEmail((string)($data['email'] ?? ''));
    $role = validateAdminRole($data['role'] ?? 'viewer');
    $password = (string)($data['password'] ?? '');
    $isGenerated = false;

    if (!$email || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        jsonResponse(['success' => false, 'error' => 'Valid email is required'], 400);
    }

    if ($password === '') {
        $password = substr(bin2hex(random_bytes(8)), 0, 12) . 'a1';
        $isGenerated = true;
    }

    validateAdminPassword($password);

    $existingUser = findAdminUserByEmail($pdo, $email);
    if ($existingUser) {
        jsonResponse(['success' => false, 'error' => 'This email is already an admin account'], 400);
    }

    try {
        $pdo->beginTransaction();

        $stmt = $pdo->prepare("INSERT INTO admin_users (email, password_hash, name, is_active) VALUES (?, ?, ?, 1)");
        $stmt->execute([$email, password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]), $name ?: 'Admin User']);
        $userId = (int)$pdo->lastInsertId();

        $roleStmt = $pdo->prepare("INSERT INTO admin_user_roles (user_id, role) VALUES (?, ?)");
        $roleStmt->execute([$userId, $role]);

        $pdo->commit();

        serverLog("Admin user created: {$email} ({$role}) by user ID {$authUser['id']}", 'INFO');
        jsonResponse([
            'success' => true,
            'id' => $userId,
            'temporaryPassword' => $password,
            'generatedPassword' => $isGenerated,
            'message' => 'Admin user created successfully',
        ], 201);
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }

        $message = stripos($e->getMessage(), 'Duplicate entry') !== false ? 'This email is already an admin account' : 'Failed to create admin user';
        serverLog('Admin user create failed: ' . $e->getMessage(), 'ERROR');
        jsonResponse(['success' => false, 'error' => $message], 400);
    }
}

if ($effectiveMethod === 'PUT') {
    $userId = (int)($data['id'] ?? 0);
    $name = sanitize($data['name'] ?? '', 200);
    $email = normalizeAdminEmail((string)($data['email'] ?? ''));
    $role = validateAdminRole($data['role'] ?? 'viewer');
    $newPassword = (string)($data['password'] ?? '');
    $isActive = isset($data['isActive']) ? (int)(!!$data['isActive']) : (isset($data['is_active']) ? (int)(!!$data['is_active']) : 1);

    if ($userId <= 0) {
        jsonResponse(['success' => false, 'error' => 'User id is required'], 400);
    }

    if (!$email || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        jsonResponse(['success' => false, 'error' => 'Valid email is required'], 400);
    }

    if ((int)$authUser['id'] === $userId && $isActive !== 1) {
        jsonResponse(['success' => false, 'error' => 'You cannot deactivate your own account'], 400);
    }

    if ($newPassword !== '') {
        validateAdminPassword($newPassword);
    }

    $existingUser = findAdminUserByEmail($pdo, $email);
    if ($existingUser && (int)$existingUser['id'] !== $userId) {
        jsonResponse(['success' => false, 'error' => 'Another admin already uses this email'], 400);
    }

    try {
        $pdo->beginTransaction();

        $stmt = $pdo->prepare("UPDATE admin_users SET name = ?, email = ?, is_active = ? WHERE id = ?");
        $stmt->execute([$name ?: 'Admin User', $email, $isActive, $userId]);

        if ($stmt->rowCount() === 0) {
            $exists = $pdo->prepare("SELECT id FROM admin_users WHERE id = ?");
            $exists->execute([$userId]);
            if (!$exists->fetch()) {
                $pdo->rollBack();
                jsonResponse(['success' => false, 'error' => 'Admin user not found'], 404);
            }
        }

        $roleStmt = $pdo->prepare("INSERT INTO admin_user_roles (user_id, role) VALUES (?, ?) ON DUPLICATE KEY UPDATE role = VALUES(role)");
        $roleStmt->execute([$userId, $role]);

        if ($newPassword !== '') {
            $passwordStmt = $pdo->prepare("UPDATE admin_users SET password_hash = ? WHERE id = ?");
            $passwordStmt->execute([password_hash($newPassword, PASSWORD_BCRYPT, ['cost' => 12]), $userId]);
        }

        $pdo->commit();
        revokeAdminUserTokens($pdo, $userId);

        serverLog("Admin user updated: {$email} ({$role}) by user ID {$authUser['id']}", 'INFO');
        jsonResponse(['success' => true, 'message' => 'Admin user updated successfully']);
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }

        $message = stripos($e->getMessage(), 'Duplicate entry') !== false ? 'Another admin already uses this email' : 'Failed to update admin user';
        serverLog('Admin user update failed: ' . $e->getMessage(), 'ERROR');
        jsonResponse(['success' => false, 'error' => $message], 400);
    }
}

if ($method === 'DELETE' || ($method === 'POST' && $action === 'delete')) {
    $userId = (int)($data['id'] ?? $_GET['id'] ?? 0);

    if ($userId <= 0) {
        jsonResponse(['success' => false, 'error' => 'User id is required'], 400);
    }

    if ((int)$authUser['id'] === $userId) {
        jsonResponse(['success' => false, 'error' => 'You cannot delete your own account'], 400);
    }

    try {
        $stmt = $pdo->prepare("SELECT id, email FROM admin_users WHERE id = ?");
        $stmt->execute([$userId]);
        $targetUser = $stmt->fetch();

        if (!$targetUser) {
            jsonResponse(['success' => false, 'error' => 'Admin user not found'], 404);
        }

        revokeAdminUserTokens($pdo, $userId);

        $pdo->prepare("DELETE FROM admin_user_roles WHERE user_id = ?")->execute([$userId]);
        $pdo->prepare("DELETE FROM admin_users WHERE id = ?")->execute([$userId]);

        serverLog("Admin user deleted: {$targetUser['email']} by user ID {$authUser['id']}", 'INFO');
        jsonResponse(['success' => true, 'message' => 'Admin user deleted successfully']);
    } catch (PDOException $e) {
        serverLog('Admin user delete failed: ' . $e->getMessage(), 'ERROR');
        jsonResponse(['success' => false, 'error' => 'Failed to delete admin user'], 500);
    }
}

jsonResponse(['success' => false, 'error' => 'Method not allowed'], 405);