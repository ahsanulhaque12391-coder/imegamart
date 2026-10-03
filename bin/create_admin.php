<?php
/**
 * One-shot admin bootstrap, run from the command line.
 *
 * Creates an admin_users row (or resets an existing one's password and role)
 * from values in private/.env. The password is never written here, never
 * printed, and never reaches git: you put it in .env on the server, run this
 * once, then blank those keys and delete this file.
 *
 * In private/.env, temporarily:
 *     ADMIN_BOOTSTRAP_EMAIL=someone@example.com
 *     ADMIN_BOOTSTRAP_PASSWORD=<the password you chose>
 *     ADMIN_BOOTSTRAP_NAME=Their Name          # optional
 *     ADMIN_BOOTSTRAP_ROLE=admin               # admin | moderator | viewer
 *
 * Then, from the account's home directory:
 *     php immbd.com/bin/create_admin.php
 *
 * CLI ONLY, on purpose. A script that mints administrators must not be
 * reachable over HTTP — leave it web-callable and the URL is a way in.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$root = dirname(__DIR__);
require_once $root . '/public_html/api/utils/env.php';
require_once $root . '/public_html/api/utils/db_config.php';

function fail(string $message): never
{
    fwrite(STDERR, "create_admin: {$message}\n");
    exit(1);
}

$email = strtolower(trim((string) envGet('ADMIN_BOOTSTRAP_EMAIL', '')));
$password = (string) envGet('ADMIN_BOOTSTRAP_PASSWORD', '');
$name = trim((string) envGet('ADMIN_BOOTSTRAP_NAME', 'Admin'));
$role = strtolower(trim((string) envGet('ADMIN_BOOTSTRAP_ROLE', 'admin')));

if ($email === '' || $password === '') {
    fail('set ADMIN_BOOTSTRAP_EMAIL and ADMIN_BOOTSTRAP_PASSWORD in private/.env first.');
}
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    fail('ADMIN_BOOTSTRAP_EMAIL is not a valid address.');
}
if (!in_array($role, ['admin', 'moderator', 'viewer'], true)) {
    fail("ADMIN_BOOTSTRAP_ROLE must be admin, moderator or viewer (got '{$role}').");
}
// Short enough to be guessed is short enough to refuse, even from a trusted file.
if (strlen($password) < 12) {
    fail('ADMIN_BOOTSTRAP_PASSWORD must be at least 12 characters.');
}

if (!dbConfigured()) {
    fail('the database is not configured — set DB_NAME and DB_USER in private/.env.');
}

try {
    $pdo = new PDO(
        'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4',
        DB_USER,
        DB_PASS,
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]
    );
} catch (Throwable $e) {
    fail('cannot reach the database — check DB_* in private/.env. (' . $e->getMessage() . ')');
}

// Same cost as setup.php uses for the first admin, so every admin row is
// hashed identically regardless of which path created it.
$hash = password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]);

$pdo->beginTransaction();
try {
    $find = $pdo->prepare('SELECT id FROM admin_users WHERE email = ?');
    $find->execute([$email]);
    $existingId = $find->fetchColumn();

    if ($existingId) {
        $pdo->prepare('UPDATE admin_users SET password_hash = ?, name = ?, is_active = 1 WHERE id = ?')
            ->execute([$hash, $name, $existingId]);
        $userId = (int) $existingId;
        $action = 'updated (password reset, re-activated)';
    } else {
        $pdo->prepare('INSERT INTO admin_users (email, password_hash, name, is_active) VALUES (?, ?, ?, 1)')
            ->execute([$email, $hash, $name]);
        $userId = (int) $pdo->lastInsertId();
        $action = 'created';
    }

    // admin_user_roles is unique per user, so this is an upsert either way.
    $pdo->prepare('INSERT INTO admin_user_roles (user_id, role) VALUES (?, ?) ON DUPLICATE KEY UPDATE role = VALUES(role)')
        ->execute([$userId, $role]);

    $pdo->commit();
} catch (Throwable $e) {
    $pdo->rollBack();
    fail('nothing was written: ' . $e->getMessage());
}

echo "Admin {$action}: {$email} (id {$userId}, role {$role})\n";
echo "\nNow, before you forget:\n";
echo "  1. Blank ADMIN_BOOTSTRAP_PASSWORD (and the other ADMIN_BOOTSTRAP_* keys) in private/.env.\n";
echo "  2. Delete this file.\n";
echo "  3. Sign in once to confirm, at the path in ADMIN_LOGIN_PATH.\n";
