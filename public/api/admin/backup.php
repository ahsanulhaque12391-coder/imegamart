<?php
/**
 * Admin → Backups. The work itself is in utils/db_backup.php.
 *   GET                                  list, and the state of the daily backup
 *   GET    ?download=FILE                download one
 *   POST   {action:"create"}             back up now
 *   POST   {action:"restore", file:FILE} restore one from the list
 *   POST   multipart, "backup" + action=restore   restore an uploaded file
 *   DELETE ?file=FILE
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/auth.php';
require_once __DIR__ . '/../middleware/cache.php';
require_once __DIR__ . '/../utils/db_backup.php';

$admin = requireAdminUser(['admin']);
$method = $_SERVER['REQUEST_METHOD'];

// Outside the web root (private/backups) — never under public_html.
migrateLegacyPrivateFiles();

/** The full path of a listed backup; answers 404 for anything else (no path traversal). */
function backupFileOr404($name): string
{
    $name = basename((string) $name);
    $path = privateBackupsDir() . '/' . $name;
    if (!preg_match(BACKUP_NAME, $name) || !is_file($path)) {
        jsonResponse(['error' => 'Backup not found'], 404);
    }
    return $path;
}

if ($method === 'GET' && !empty($_GET['download'])) {
    $path = backupFileOr404($_GET['download']);
    header('Content-Type: application/octet-stream');
    header('Content-Disposition: attachment; filename="' . basename($path) . '"');
    header('Content-Length: ' . filesize($path));
    header('Cache-Control: no-store');
    readfile($path);
    exit;
}

if ($method === 'GET') {
    jsonResponse(['success' => true, 'backups' => backupList(), 'daily' => backupDailyState()]);
}

if ($method === 'POST') {
    $upload = $_FILES['backup'] ?? null;
    $data = $upload !== null ? $_POST : getInput();
    // A backup or a restore must finish even if the browser tab is closed.
    ignore_user_abort(true);
    set_time_limit(600);

    // No default action: an upload over the server's size limit arrives here empty.
    if (($data['action'] ?? '') === 'create') {
        try {
            $made = backupCreate(getDB(), 'manual');
            backupPrune();
        } catch (Throwable $e) {
            serverLog('Backup failed: ' . $e->getMessage(), 'ERROR');
            jsonResponse(['error' => 'Backup failed: ' . $e->getMessage()], 500);
        }
        serverLog("Database backup created: {$made['filename']}", 'INFO');
        jsonResponse(['success' => true, 'filename' => $made['filename'], 'bytes' => $made['bytes'], 'rows' => $made['rows'], 'tables' => count($made['tables'])]);
    }

    if (($data['action'] ?? '') === 'restore') {
        if ($upload !== null && ($upload['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($upload['tmp_name']))) {
            jsonResponse(['error' => 'The file did not arrive. The server accepts files up to ' . ini_get('upload_max_filesize') . '.'], 400);
        }
        $path = $upload !== null ? $upload['tmp_name'] : backupFileOr404($data['file'] ?? '');
        try {
            $done = backupRestore(getDB(), $path);
        } catch (Throwable $e) {
            serverLog("Backup restore failed, data unchanged (admin ID {$admin['id']}): " . $e->getMessage(), 'ERROR');
            jsonResponse(['error' => 'Nothing was changed. ' . $e->getMessage()], 422);
        }
        cacheInvalidate('');
        serverLog("Backup restored by admin ID {$admin['id']}; previous data saved as {$done['safetyBackup']}", 'WARN');
        jsonResponse(['success' => true] + $done);
    }

    jsonResponse(['error' => 'Say what to do: create or restore. A file that is too large also ends up here.'], 400);
}

if ($method === 'DELETE') {
    $path = backupFileOr404($_GET['file'] ?? '');
    if (!unlink($path)) {
        jsonResponse(['error' => 'The backup could not be deleted'], 500);
    }
    serverLog('Backup deleted: ' . basename($path), 'INFO');
    jsonResponse(['success' => true]);
}

jsonResponse(['error' => 'Method not allowed'], 405);
