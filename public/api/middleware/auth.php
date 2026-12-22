<?php
/**
 * Authentication Middleware — Cache-Optimized
 * Validates admin token from Authorization header
 * Uses cache layer to reduce DB hits on every admin request
 */

require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/cache.php';
require_once __DIR__ . '/../utils/admin_schema.php';
require_once __DIR__ . '/../utils/cookies.php';

function getBearerToken(): string {
    $authHeaders = [];

    if (function_exists('getallheaders')) {
        $headers = getallheaders();
        foreach ($headers as $key => $value) {
            if (strtolower((string)$key) === 'authorization' && is_string($value) && trim($value) !== '') {
                $authHeaders[] = $value;
            }
        }
    }

    if (function_exists('apache_request_headers')) {
        $headers = apache_request_headers();
        foreach ($headers as $key => $value) {
            if (strtolower((string)$key) === 'authorization' && is_string($value) && trim($value) !== '') {
                $authHeaders[] = $value;
            }
        }
    }

    foreach (['HTTP_AUTHORIZATION', 'REDIRECT_HTTP_AUTHORIZATION', 'Authorization'] as $serverKey) {
        $value = $_SERVER[$serverKey] ?? '';
        if (is_string($value) && trim($value) !== '') {
            $authHeaders[] = $value;
        }
    }

    foreach ($authHeaders as $authHeader) {
        if (preg_match('/^Bearer\s+(.+)$/i', trim($authHeader), $matches)) {
            return trim($matches[1]);
        }
    }

    // C1: fall back to the httpOnly session cookie when no Bearer header is present.
    $cookieToken = getCookieToken(IM_ADMIN_COOKIE);
    if ($cookieToken !== '') {
        return $cookieToken;
    }

    return '';
}

/**
 * The signed-in admin for a PUBLIC read endpoint, or null for everyone else.
 * Never exits and never sends a response: a storefront visitor simply gets the
 * public shape. Uses the same token cache as requireAdminUser().
 */
function optionalAdminUser(): ?array {
    $token = getBearerToken();
    if ($token === '' || strlen($token) !== 64) {
        return null;
    }
    $cached = cacheGet("auth:token:$token");
    $cacheExpiry = is_array($cached) ? strtotime((string) ($cached['expiry'] ?? '')) : false;
    if ($cached !== null && (empty($cached['valid']) || ($cacheExpiry && $cacheExpiry > time() && $cacheExpiry - time() <= IM_ADMIN_SESSION_SECONDS))) {
        return !empty($cached['valid']) && !empty($cached['userId'])
            ? ['id' => (int) $cached['userId'], 'email' => $cached['email'] ?? '', 'name' => $cached['name'] ?? 'Admin', 'role' => $cached['role'] ?? 'admin']
            : null;
    }
    try {
        $pdo = getDB();
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = ?");
        $stmt->execute(["auth_token_$token"]);
        $tokenData = json_decode((string) $stmt->fetchColumn(), true);
        if (!$tokenData || empty($tokenData['userId']) || strtotime($tokenData['expiry']) < time()) {
            cacheSet("auth:token:$token", ['valid' => false], 300);
            return null;
        }
        $userStmt = $pdo->prepare("SELECT au.id, au.email, au.name, COALESCE(au.is_active, 1) AS is_active, COALESCE(aur.role, 'admin') AS role
            FROM admin_users au LEFT JOIN admin_user_roles aur ON aur.user_id = au.id WHERE au.id = ?");
        $userStmt->execute([(int) $tokenData['userId']]);
        $user = $userStmt->fetch();
        if (!$user || (int) $user['is_active'] !== 1) {
            return null;
        }
        $tokenData['expiry'] = renewAdminSessionIfNeeded($pdo, $token, $tokenData);
        cacheSet("auth:token:$token", ['valid' => true, 'userId' => (int) $user['id'], 'role' => $user['role'], 'email' => $user['email'], 'name' => $user['name'], 'expiry' => $tokenData['expiry']],
            min(IM_ADMIN_SESSION_SECONDS, max(1, strtotime($tokenData['expiry']) - time())));
        return ['id' => (int) $user['id'], 'email' => $user['email'], 'name' => $user['name'], 'role' => $user['role']];
    } catch (PDOException $e) {
        return null;
    }
}

function requireAdmin(array $allowedRoles = ['admin', 'moderator', 'viewer']): int {
    $admin = requireAdminUser($allowedRoles);
    return (int)$admin['id'];
}

function requireAdminUser(array $allowedRoles = ['admin', 'moderator', 'viewer']): array {
    $token = getBearerToken();

    if (!$token) {
        http_response_code(401);
        echo json_encode(['success' => false, 'error' => 'Authentication required']);
        exit;
    }

    if (empty($token) || strlen($token) !== 64) {
        http_response_code(401);
        echo json_encode(['success' => false, 'error' => 'Invalid token format']);
        exit;
    }

    // C1: CSRF check for state-changing requests (no-op until CSRF_ENFORCE is enabled).
    if (!verifyCsrfForToken($token)) {
        http_response_code(403);
        echo json_encode(['success' => false, 'error' => 'CSRF validation failed']);
        exit;
    }

    // Check cache first (avoids DB query on every admin request)
    $cached = cacheGet("auth:token:$token");
    $cacheExpiry = is_array($cached) ? strtotime((string) ($cached['expiry'] ?? '')) : false;
    // Fall through to the DB when expired or when a legacy session still has
    // >5h left (it must be clamped); inside the cap the cache is authoritative.
    $clampDue = !empty($cached['valid']) && (!$cacheExpiry || $cacheExpiry <= time() || $cacheExpiry - time() > IM_ADMIN_SESSION_SECONDS);
    if ($cached !== null && !$clampDue) {
        if (!empty($cached['valid']) && !empty($cached['userId'])) {
            $role = $cached['role'] ?? 'admin';
            if (!in_array($role, $allowedRoles, true)) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'You do not have permission to access this resource']);
                exit;
            }

            return [
                'id' => (int)$cached['userId'],
                'email' => $cached['email'] ?? '',
                'name' => $cached['name'] ?? 'Admin',
                'role' => $role,
            ];
        }
        http_response_code(401);
        echo json_encode(['success' => false, 'error' => 'Invalid or expired token']);
        exit;
    }

    try {
        $pdo = getDB();
        ensureAdminSchema($pdo);
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = ?");
        $stmt->execute(["auth_token_$token"]);
        $row = $stmt->fetch();

        if (!$row) {
            cacheSet("auth:token:$token", ['valid' => false], 300);
            http_response_code(401);
            echo json_encode(['success' => false, 'error' => 'Invalid or expired token']);
            exit;
        }

        $tokenData = json_decode($row['setting_value'], true);
        if (!$tokenData || empty($tokenData['userId']) || strtotime($tokenData['expiry']) < time()) {
            $pdo->prepare("DELETE FROM site_settings WHERE setting_key = ?")->execute(["auth_token_$token"]);
            cacheDelete("auth:token:$token");
            http_response_code(401);
            echo json_encode(['success' => false, 'error' => 'Token expired']);
            exit;
        }

        $userStmt = $pdo->prepare("SELECT au.id, au.email, au.name, COALESCE(au.is_active, 1) AS is_active, COALESCE(aur.role, 'admin') AS role
            FROM admin_users au
            LEFT JOIN admin_user_roles aur ON aur.user_id = au.id
            WHERE au.id = ?");
        $userStmt->execute([(int)$tokenData['userId']]);
        $user = $userStmt->fetch();

        if (!$user || (int)$user['is_active'] !== 1) {
            $pdo->prepare("DELETE FROM site_settings WHERE setting_key = ?")->execute(["auth_token_$token"]);
            cacheDelete("auth:token:$token");
            http_response_code(401);
            echo json_encode(['success' => false, 'error' => 'Account is inactive or unavailable']);
            exit;
        }

        if (!in_array($user['role'], $allowedRoles, true)) {
            http_response_code(403);
            echo json_encode(['success' => false, 'error' => 'You do not have permission to access this resource']);
            exit;
        }

        $tokenData['expiry'] = renewAdminSessionIfNeeded($pdo, $token, $tokenData);
        // Cache for remaining validity period
        $ttl = min(IM_ADMIN_SESSION_SECONDS, strtotime($tokenData['expiry']) - time());
        cacheSet("auth:token:$token", [
            'valid' => true,
            'userId' => (int)$user['id'],
            'role' => $user['role'],
            'email' => $user['email'],
            'name' => $user['name'],
            'expiry' => $tokenData['expiry'],
        ], $ttl);

        return [
            'id' => (int)$user['id'],
            'email' => $user['email'],
            'name' => $user['name'],
            'role' => $user['role'],
        ];
    } catch (PDOException $e) {
        serverLog('Auth middleware DB error: ' . $e->getMessage(), 'ERROR');
        http_response_code(500);
        echo json_encode(['success' => false, 'error' => 'Authentication service unavailable']);
        exit;
    }
}
