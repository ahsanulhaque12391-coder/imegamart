<?php
/**
 * Additive migration runner for the order gate + SMS outbox tables.
 *
 *   php bin/migrate_guard_sms.php            apply (CREATE TABLE IF NOT EXISTS)
 *   php bin/migrate_guard_sms.php --status   show which tables exist
 *   php bin/migrate_guard_sms.php --rollback drop ONLY the tables this adds
 *
 * Rollback is safe because the migration never alters or drops a pre-existing
 * table: orders, products, customers and settings are untouched. Dropping these
 * tables returns the shop to its previous behaviour (the gate then has no
 * blacklist to consult and orders.php falls back to structural validation only
 * once the code is also reverted).
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

/**
 * Resolve the API directory explicitly so this works from any working directory
 * and under either layout:
 *   repo/local : <root>/public/api
 *   cPanel     : <root>/public_html/api   (bin/ kept beside public_html)
 * IMEGAMART_API_DIR overrides both when the site lives somewhere else.
 */
$apiDir = getenv('IMEGAMART_API_DIR') ?: '';
if ($apiDir === '') {
    $root = dirname(__DIR__);
    foreach ([$root . '/public/api', $root . '/public_html/api', $root . '/api'] as $candidate) {
        if (is_file($candidate . '/config.php')) {
            $apiDir = $candidate;
            break;
        }
    }
}
if ($apiDir === '' || !is_file($apiDir . '/config.php')) {
    fwrite(STDERR, "Cannot locate the API directory. Set IMEGAMART_API_DIR to the folder containing config.php." . PHP_EOL);
    exit(1);
}
require_once $apiDir . '/config.php';
require_once $apiDir . '/utils/guard_schema.php';

$options = getopt('', ['status', 'rollback', 'force']);
$pdo = getDB();
$tables = array_keys(guardSchemaStatements());

function tableExists(PDO $pdo, string $table): bool
{
    // information_schema rather than `SHOW TABLES LIKE ?`: SHOW does not accept
    // a bound parameter under native prepared statements and silently matches
    // nothing, which made every table look missing.
    try {
        $stmt = $pdo->prepare(
            'SELECT 1 FROM information_schema.tables
              WHERE table_schema = DATABASE() AND table_name = ? LIMIT 1'
        );
        $stmt->execute([$table]);
        return (bool) $stmt->fetch();
    } catch (PDOException $e) {
        return false;
    }
}

if (isset($options['status'])) {
    foreach ($tables as $table) {
        printf("%-22s %s%s", $table, tableExists($pdo, $table) ? 'present' : 'missing', PHP_EOL);
    }
    exit(0);
}

if (isset($options['rollback'])) {
    if (!isset($options['force'])) {
        fwrite(STDERR, "Rollback drops these tables and everything in them:\n  "
            . implode("\n  ", $tables)
            . "\nRe-run with --rollback --force to confirm.\n");
        exit(1);
    }
    foreach (array_reverse($tables) as $table) {
        try {
            $pdo->exec("DROP TABLE IF EXISTS `$table`");
            echo "dropped $table" . PHP_EOL;
        } catch (PDOException $e) {
            echo "FAILED $table: " . $e->getMessage() . PHP_EOL;
        }
    }
    exit(0);
}

foreach (guardSchemaApply($pdo) as $row) {
    printf("%-22s %s%s%s", $row['table'], $row['status'],
        isset($row['error']) ? ' — ' . $row['error'] : '', PHP_EOL);
}
