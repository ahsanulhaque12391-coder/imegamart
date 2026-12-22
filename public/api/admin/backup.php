<?php
/**
 * Database Backup API
 * GET: List backups
 * POST: Create backup
 * DELETE: Delete backup
 * GET ?download=filename: Download backup
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/auth.php';
require_once __DIR__ . '/../middleware/cache.php';
require_once __DIR__ . '/../utils/private_paths.php';

$admin = requireAdminUser(['admin']);
$method = $_SERVER['REQUEST_METHOD'];

// Outside the web root (private/backups) — never under public_html.
migrateLegacyPrivateFiles();
$backupDir = privateBackupsDir();

$backupTables = [
    'categories',
    'products',
    'customers',
    'coupons',
    'subscribers',
    'reviews',
    'site_settings',
    'admin_users',
    'admin_user_roles',
    'courier_settings',
    'payment_settings',
    'orders',
    'order_items',
    'payment_transactions',
    'courier_orders',
];

$restoreClearOrder = array_reverse($backupTables);

function getFilteredTableRows(PDO $pdo, string $table): array {
    if ($table === 'site_settings') {
        $stmt = $pdo->query("SELECT * FROM site_settings WHERE setting_key NOT LIKE 'auth_token_%' AND setting_key NOT LIKE 'reset_%'");
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    $stmt = $pdo->query("SELECT * FROM `{$table}`");
    return $stmt->fetchAll(PDO::FETCH_ASSOC);
}

function createJsonBackupFile(PDO $pdo, string $filepath, array $tables): void {
    $payload = [
        'meta' => [
            'format' => 'imegamart-json-backup',
            'version' => 1,
            'exported_at' => date('c'),
            'site_domain' => defined('SITE_DOMAIN') ? SITE_DOMAIN : '',
            'created_by' => 'admin-backup',
        ],
        'tables' => [],
    ];

    foreach ($tables as $table) {
        $payload['tables'][$table] = getFilteredTableRows($pdo, $table);
    }

    file_put_contents($filepath, json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
}

function createSqlBackupFile(PDO $pdo, string $filepath, array $tables): void {
    $sql = "-- iMegaMart Database Backup\n";
    $sql .= "-- Generated: " . date('Y-m-d H:i:s') . "\n";
    $sql .= "-- Database: " . DB_NAME . "\n\n";
    $sql .= "SET NAMES utf8mb4;\n";
    $sql .= "SET FOREIGN_KEY_CHECKS = 0;\n\n";

    foreach ($tables as $table) {
        $create = $pdo->query("SHOW CREATE TABLE `{$table}`")->fetch();
        $sql .= "-- Table: {$table}\n";
        $sql .= "DROP TABLE IF EXISTS `{$table}`;\n";
        $sql .= $create['Create Table'] . ";\n\n";

        $rows = getFilteredTableRows($pdo, $table);
        if (count($rows) > 0) {
            $columns = array_keys($rows[0]);
            $colList = '`' . implode('`, `', $columns) . '`';

            foreach (array_chunk($rows, 500) as $chunk) {
                $values = [];
                foreach ($chunk as $row) {
                    $vals = array_map(function ($v) use ($pdo) {
                        if ($v === null) return 'NULL';
                        return $pdo->quote($v);
                    }, array_values($row));
                    $values[] = '(' . implode(', ', $vals) . ')';
                }
                $sql .= "INSERT INTO `{$table}` ({$colList}) VALUES\n" . implode(",\n", $values) . ";\n\n";
            }
        }
    }

    $sql .= "SET FOREIGN_KEY_CHECKS = 1;\n";
    file_put_contents($filepath, $sql);
}

function clearAuthTokenCaches(PDO $pdo): void {
    try {
        $tokens = $pdo->query("SELECT setting_key FROM site_settings WHERE setting_key LIKE 'auth_token_%'")->fetchAll(PDO::FETCH_COLUMN);
        foreach ($tokens as $settingKey) {
            $rawToken = substr((string)$settingKey, strlen('auth_token_'));
            if ($rawToken) {
                cacheDelete("auth:token:$rawToken");
            }
        }
    } catch (PDOException $e) {
        serverLog('Backup auth cache clear failed: ' . $e->getMessage(), 'ERROR');
    }
}

function restoreJsonBackupFile(PDO $pdo, string $tmpPath, array $tableOrder, array $clearOrder): array {
    $content = file_get_contents($tmpPath);
    $decoded = json_decode($content, true);

    if (!is_array($decoded) || !isset($decoded['tables']) || !is_array($decoded['tables'])) {
        throw new RuntimeException('Invalid JSON backup file');
    }

    $tables = $decoded['tables'];
    $availableTables = array_values(array_filter($tableOrder, fn($table) => array_key_exists($table, $tables)));

    if (empty($availableTables)) {
        throw new RuntimeException('No valid backup tables found in this file');
    }

    $restoredRows = 0;

    $pdo->beginTransaction();
    try {
        clearAuthTokenCaches($pdo);
        $pdo->exec("SET FOREIGN_KEY_CHECKS = 0");

        foreach ($clearOrder as $table) {
            if (!in_array($table, $availableTables, true)) {
                continue;
            }

            $pdo->exec("DELETE FROM `{$table}`");
            if ($table !== 'site_settings') {
                try {
                    $pdo->exec("ALTER TABLE `{$table}` AUTO_INCREMENT = 1");
                } catch (PDOException $e) {
                    /* ignore tables without auto increment */
                }
            }
        }

        foreach ($availableTables as $table) {
            $rows = is_array($tables[$table]) ? $tables[$table] : [];
            if (empty($rows)) {
                continue;
            }

            foreach ($rows as $row) {
                if (!is_array($row) || empty($row)) {
                    continue;
                }

                $columns = array_keys($row);
                $placeholders = implode(', ', array_fill(0, count($columns), '?'));
                $quotedColumns = '`' . implode('`, `', $columns) . '`';
                $stmt = $pdo->prepare("INSERT INTO `{$table}` ({$quotedColumns}) VALUES ({$placeholders})");
                $stmt->execute(array_values($row));
                $restoredRows++;
            }
        }

        $pdo->exec("SET FOREIGN_KEY_CHECKS = 1");
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        try {
            $pdo->exec("SET FOREIGN_KEY_CHECKS = 1");
        } catch (Throwable $restoreException) {
            /* noop */
        }
        throw $e;
    }

    return [
        'tables' => $availableTables,
        'rows' => $restoredRows,
    ];
}

function formatBytes($bytes) {
    if ($bytes >= 1073741824) return round($bytes / 1073741824, 2) . ' GB';
    if ($bytes >= 1048576) return round($bytes / 1048576, 2) . ' MB';
    if ($bytes >= 1024) return round($bytes / 1024, 2) . ' KB';
    return $bytes . ' B';
}

// privateBackupsDir() creates the directory (0700) with a deny-all guard.

// ── GET: List backups or download ──
if ($method === 'GET') {
    // Download specific backup
    if (!empty($_GET['download'])) {
        $filename = basename($_GET['download']); // prevent path traversal
        $filepath = $backupDir . '/' . $filename;
        
        if (!file_exists($filepath) || !preg_match('/^backup_\d{4}-\d{2}-\d{2}_\d{6}(_[a-f0-9]{8,32})?\.(json|sql|zip)$/', $filename)) {
            jsonResponse(['error' => 'Backup not found'], 404);
        }

        $extension = pathinfo($filename, PATHINFO_EXTENSION);
        header('Content-Type: ' . ($extension === 'json' ? 'application/json' : 'application/octet-stream'));
        header('Content-Disposition: attachment; filename="' . $filename . '"');
        header('Content-Length: ' . filesize($filepath));
        header('Cache-Control: no-cache');
        readfile($filepath);
        exit;
    }
    
    // List backups
    $backups = [];
    $files = glob($backupDir . '/backup_*.{json,sql,zip}', GLOB_BRACE);
    if ($files) {
        foreach ($files as $file) {
            $backups[] = [
                'filename' => basename($file),
                'size' => filesize($file),
                'sizeFormatted' => formatBytes(filesize($file)),
                'created' => date('Y-m-d H:i:s', filemtime($file)),
                'type' => pathinfo($file, PATHINFO_EXTENSION),
            ];
        }
        // Sort by newest first
        usort($backups, fn($a, $b) => strtotime($b['created']) - strtotime($a['created']));
    }
    
    jsonResponse(['success' => true, 'backups' => $backups, 'directory' => 'private/backups (outside web root)']);
}

// ── POST: Create backup ──
if ($method === 'POST') {
    if (!empty($_FILES['backup'])) {
        try {
            $result = restoreJsonBackupFile(getDB(), $_FILES['backup']['tmp_name'], $backupTables, $restoreClearOrder);
            serverLog("JSON backup restored by admin ID {$admin['id']}", 'INFO');
            jsonResponse([
                'success' => true,
                'message' => 'Backup restored successfully.',
                'restoredTables' => $result['tables'],
                'rows' => $result['rows'],
            ]);
        } catch (Throwable $e) {
            serverLog('Backup restore failed: ' . $e->getMessage(), 'ERROR');
            jsonResponse(['error' => 'Backup restore failed: ' . $e->getMessage()], 500);
        }
    }

    $data = getInput();
    $action = $data['action'] ?? 'create';
    if ($action === 'restore') {
        jsonResponse(['error' => 'Upload a JSON backup file to restore data'], 400);
    }

    $format = strtolower($data['format'] ?? 'json');
    if (!in_array($format, ['json', 'sql'], true)) {
        jsonResponse(['error' => 'Invalid backup format'], 400);
    }

    // Random suffix: the filename must not be guessable from the clock.
    $timestamp = date('Y-m-d_His') . '_' . bin2hex(random_bytes(8));
    $baseFile = $backupDir . "/backup_{$timestamp}.{$format}";

    try {
        $pdo = getDB();

        if ($format === 'json') {
            createJsonBackupFile($pdo, $baseFile, $backupTables);
            $finalFile = $baseFile;
        } else {
            createSqlBackupFile($pdo, $baseFile, $backupTables);
            $zipFile = $backupDir . "/backup_{$timestamp}.zip";
            if (class_exists('ZipArchive')) {
                $zip = new ZipArchive();
                if ($zip->open($zipFile, ZipArchive::CREATE | ZipArchive::OVERWRITE) === true) {
                    $zip->addFile($baseFile, basename($baseFile));
                    $zip->close();
                    unlink($baseFile);
                    $finalFile = $zipFile;
                } else {
                    $finalFile = $baseFile;
                }
            } else {
                $finalFile = $baseFile;
            }
        }

        $oldFiles = glob($backupDir . '/backup_*.{json,sql,zip}', GLOB_BRACE);
        $cutoff = time() - (14 * 86400);
        foreach ($oldFiles as $f) {
            if (filemtime($f) < $cutoff) unlink($f);
        }

        @chmod($finalFile, 0600);
        serverLog("Database backup created: " . basename($finalFile), 'INFO');

        jsonResponse([
            'success' => true,
            'filename' => basename($finalFile),
            'size' => formatBytes(filesize($finalFile)),
            'message' => strtoupper($format) . ' backup created successfully.',
        ]);
    } catch (\Exception $e) {
        serverLog("Backup failed: " . $e->getMessage(), 'ERROR');
        jsonResponse(['error' => 'Backup failed: ' . $e->getMessage()], 500);
    }
}

// ── DELETE: Remove backup ──
if ($method === 'DELETE') {
    $filename = basename($_GET['file'] ?? '');
    if (!$filename || !preg_match('/^backup_\d{4}-\d{2}-\d{2}_\d{6}(_[a-f0-9]{8,32})?\.(json|sql|zip)$/', $filename)) {
        jsonResponse(['error' => 'Invalid filename'], 400);
    }
    
    $filepath = $backupDir . '/' . $filename;
    if (!file_exists($filepath)) {
        jsonResponse(['error' => 'Backup not found'], 404);
    }
    
    unlink($filepath);
    serverLog("Backup deleted: {$filename}", 'INFO');
    jsonResponse(['success' => true, 'message' => 'Backup deleted.']);
}

jsonResponse(['error' => 'Method not allowed'], 405);
