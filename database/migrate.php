<?php
/**
 * Additive database migration — cPanel Terminal / cron safe, no Node.
 *
 *   php database/migrate.php           apply every module's schema, then add anything still missing
 *   php database/migrate.php --status  list tables and what is missing; change nothing
 *
 * The installer (api/setup.php) and Admin → Database run the same routine
 * (utils/schema_health.php), so running this after them is a no-op. It calls
 * the modules' own idempotent schema functions, then adds the tables, columns
 * and indexes the schema manifest still finds missing. It never drops,
 * truncates or rewrites existing rows, so running it twice is harmless.
 *
 * The API directory is found the same way bin/sms_worker.php finds it:
 *   IMEGAMART_API_DIR, else <root>/public_html/api (cPanel), else <root>/public/api.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$apiDir = getenv('IMEGAMART_API_DIR') ?: '';
if ($apiDir === '') {
    $root = dirname(__DIR__);
    foreach (['/public_html/api', '/public/api'] as $candidate) {
        if (is_file($root . $candidate . '/config.php')) {
            $apiDir = $root . $candidate;
            break;
        }
    }
}
if ($apiDir === '' || !is_file($apiDir . '/config.php')) {
    fwrite(STDERR, 'Cannot locate the API directory. Set IMEGAMART_API_DIR to the folder containing config.php.' . PHP_EOL);
    exit(1);
}

require_once $apiDir . '/config.php';
require_once $apiDir . '/utils/schema_health.php';

// Exits with a clear message (and status 1) when the database is not configured.
$pdo = getDB();

$tables = static function () use ($pdo): array {
    return $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
};

// Created by the installer (api/setup.php), which also seeds the first admin.
$baseTables = ['admin_users', 'products', 'categories', 'orders', 'site_settings'];
$missingBase = array_values(array_diff($baseTables, $tables()));

if (in_array('--status', $argv, true)) {
    $present = $tables();
    sort($present);
    echo 'Tables (' . count($present) . '): ' . implode(', ', $present) . PHP_EOL;
    echo $missingBase
        ? 'Installer not run yet. Missing: ' . implode(', ', $missingBase) . PHP_EOL
        : 'Base tables present.' . PHP_EOL;
    $missing = schemaMissingItems(schemaHealth($pdo, false));
    echo $missing ? 'Missing against the schema manifest: ' . implode(', ', $missing) . PHP_EOL : 'Nothing missing against the schema manifest.' . PHP_EOL;
    exit(0);
}

if ($missingBase) {
    fwrite(STDERR, 'Base tables are missing (' . implode(', ', $missingBase) . '). '
        . 'Run the installer first: https://YOUR-DOMAIN/api/setup.php?key=YOUR_SETUP_KEY' . PHP_EOL);
    exit(1);
}

$before = $tables();
$failed = 0;
foreach (schemaModuleSteps() as $label => $step) {
    try {
        $step($pdo);
        echo "  ok    $label" . PHP_EOL;
    } catch (Throwable $e) {
        $failed++;
        fwrite(STDERR, "  FAIL  $label: " . $e->getMessage() . PHP_EOL);
    }
}

// Anything the manifest still finds missing (first-use columns, indexes).
$repair = schemaRepair($pdo);
foreach ($repair['added'] as $item) {
    echo "  added $item" . PHP_EOL;
}
foreach ($repair['errors'] as $error) {
    $failed++;
    fwrite(STDERR, "  FAIL  {$error['item']}: {$error['error']}" . PHP_EOL);
}
foreach ($repair['manual'] as $item) {
    fwrite(STDERR, "  MANUAL $item cannot be added automatically" . PHP_EOL);
}

$added = array_values(array_diff($tables(), $before));
echo ($added ? 'New tables: ' . implode(', ', $added) : 'No new tables (already up to date).') . PHP_EOL;
exit($failed > 0 ? 1 : 0);
