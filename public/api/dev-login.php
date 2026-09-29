<?php
/**
 * LOCAL DEVELOPMENT ONLY — mint an admin session without a password.
 *
 * This does NOT weaken the authentication code. requireAdmin() is untouched:
 * this endpoint issues a genuine, expiring, DB-backed token for an existing
 * active admin user, exactly as auth.php does after a successful login. The
 * difference is only that it skips the password check.
 *
 * It is inert unless ALL of these hold, so shipping the file by accident is not
 * enough to open anything:
 *   1. ADMIN_DEV_LOGIN=true in the private .env  (that file is never deployed)
 *   2. The connection peer is loopback (127.0.0.1 / ::1)
 *   3. The Host header is localhost / 127.0.0.1 / *.localhost
 *   4. The request is not HTTPS (a real deployment terminates TLS)
 *
 * Any failure returns a flat 404, so the endpoint is not even discoverable in
 * an environment where it is disabled.
 *
 * DELETE THIS FILE BEFORE DEPLOYING TO cPANEL. See docs/ORDER_GUARD_SMS.md.
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/utils/env.php';
require_once __DIR__ . '/utils/cookies.php';
require_once __DIR__ . '/utils/admin_schema.php';
require_once __DIR__ . '/middleware/cache.php';

/** Refuse without explanation — an attacker learns nothing from a 404. */
function devLoginRefuse(string $reason): void
{
    serverLog('dev-login refused: ' . $reason, 'WARNING');
    http_response_code(404);
    echo json_encode(['success' => false, 'error' => 'Not found']);
    exit;
}

// ── Gate 1: explicit opt-in, from the private .env only ──────────────────────
if (!envBool('ADMIN_DEV_LOGIN', false)) {
    devLoginRefuse('ADMIN_DEV_LOGIN is not enabled');
}

// ── Gate 2: the TCP peer must be this machine ────────────────────────────────
$peer = $_SERVER['REMOTE_ADDR'] ?? '';
if (!in_array($peer, ['127.0.0.1', '::1', '0:0:0:0:0:0:0:1'], true)) {
    devLoginRefuse('non-loopback peer: ' . $peer);
}

// ── Gate 3: the Host must look local ─────────────────────────────────────────
$host = strtolower((string) ($_SERVER['HTTP_HOST'] ?? ''));
$hostName = preg_replace('/:\d+$/', '', $host);
$localHosts = ['localhost', '127.0.0.1', '::1', '[::1]'];
if (!in_array($hostName, $localHosts, true) && substr($hostName, -10) !== '.localhost') {
    devLoginRefuse('non-local host header: ' . $host);
}

// ── Gate 4: a real deployment serves this over TLS ───────────────────────────
$https = (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off')
    || (int) ($_SERVER['SERVER_PORT'] ?? 0) === 443;
if ($https) {
    devLoginRefuse('refusing over HTTPS');
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    devLoginRefuse('method ' . $_SERVER['REQUEST_METHOD']);
}

$pdo = getDB();
ensureAdminSchema($pdo);

$data = getInput();
$requestedEmail = trim((string) ($data['email'] ?? ''));

// Pick the requested admin, or the single active admin when none is named.
if ($requestedEmail !== '') {
    $stmt = $pdo->prepare(
        "SELECT au.id, au.email, au.name, COALESCE(au.is_active, 1) AS is_active,
                COALESCE(aur.role, 'admin') AS role
           FROM admin_users au
           LEFT JOIN admin_user_roles aur ON aur.user_id = au.id
          WHERE au.email = ? LIMIT 1"
    );
    $stmt->execute([$requestedEmail]);
} else {
    $stmt = $pdo->query(
        "SELECT au.id, au.email, au.name, COALESCE(au.is_active, 1) AS is_active,
                COALESCE(aur.role, 'admin') AS role
           FROM admin_users au
           LEFT JOIN admin_user_roles aur ON aur.user_id = au.id
          WHERE COALESCE(au.is_active, 1) = 1
          ORDER BY au.id ASC LIMIT 1"
    );
}
$user = $stmt->fetch();

if (!$user) {
    jsonResponse(['success' => false, 'error' => 'No admin user found in this database.'], 404);
}
// An inactive account stays inactive: this shortcut skips the password, nothing else.
if ((int) $user['is_active'] !== 1) {
    jsonResponse(['success' => false, 'error' => 'That admin account is inactive.'], 403);
}

// ── Mint a genuine session, shorter-lived than a real login ──────────────────
$token = bin2hex(random_bytes(32));
$expiry = date('Y-m-d H:i:s', strtotime('+8 hours'));
$tokenData = json_encode([
    'token'  => $token,
    'userId' => (int) $user['id'],
    'role'   => $user['role'],
    'email'  => $user['email'],
    'name'   => $user['name'],
    'expiry' => $expiry,
    'origin' => 'dev-login',   // so these are identifiable in site_settings
]);

$pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?)
               ON DUPLICATE KEY UPDATE setting_value = ?")
    ->execute(["auth_token_$token", $tokenData, $tokenData]);

cacheSet("auth:token:$token", [
    'valid'  => true,
    'userId' => (int) $user['id'],
    'role'   => $user['role'],
    'email'  => $user['email'],
    'name'   => $user['name'],
], 28800);

setAdminAuthCookie($token);

serverLog('DEV LOGIN used for ' . $user['email'] . ' (password bypassed, loopback only)', 'WARNING');

// The token itself is never returned — it lives in the httpOnly cookie, exactly
// as after a real login. Only the non-secret session descriptor comes back.
jsonResponse([
    'success' => true,
    'devLogin' => true,
    'user' => [
        'id'    => (int) $user['id'],
        'email' => $user['email'],
        'name'  => $user['name'],
        'role'  => $user['role'],
    ],
]);
