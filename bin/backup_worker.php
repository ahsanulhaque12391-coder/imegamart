<?php
/**
 * Daily database backup — called by the same cron loop as the SMS and Telegram
 * workers. Safe to call every minute: it does nothing (and prints nothing)
 * until the day's backup is due at 03:00 Dhaka time, and it catches up after
 * downtime. Files go to private/backups, are kept 14 days, and are listed in
 * Admin → Backups.
 *
 *   php bin/backup_worker.php              the day's backup, if it is due
 *   php bin/backup_worker.php --now        one more backup right now
 *   php bin/backup_worker.php --check=FILE would this file restore? changes nothing
 *
 * Prints table and row counts only, never customer data.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$apiDir = getenv('IMEGAMART_API_DIR') ?: '';
foreach (['/public_html/api', '/public/api'] as $candidate) {
    if ($apiDir === '' && is_file(dirname(__DIR__) . $candidate . '/config.php')) {
        $apiDir = dirname(__DIR__) . $candidate;
    }
}
if ($apiDir === '' || !is_file($apiDir . '/config.php')) {
    fwrite(STDERR, 'Cannot locate the API directory. Set IMEGAMART_API_DIR to the folder containing config.php.' . PHP_EOL);
    exit(1);
}
require_once $apiDir . '/config.php';
require_once $apiDir . '/utils/db_backup.php';

$options = getopt('', ['now', 'check:']);
try {
    if (isset($options['check'])) {
        $check = backupCheck(getDB(), $options['check']);
        echo 'OK: made ' . $check['created_at'] . ', ' . count($check['tables']) . ' tables, ' . array_sum($check['tables']) . ' rows'
            . ($check['untouched'] ? '; not in the file: ' . implode(', ', $check['untouched']) : '') . PHP_EOL;
        exit;
    }
    $made = backupRunDaily(getDB(), isset($options['now']));
    if ($made !== null) {
        echo date('c') . " backup_worker {$made['filename']} " . count($made['tables']) . " tables, {$made['rows']} rows, {$made['bytes']} bytes, removed {$made['removed']} old" . PHP_EOL;
    }
} catch (Throwable $e) {
    serverLog('Daily backup failed: ' . $e->getMessage(), 'CRITICAL');
    fwrite(STDERR, date('c') . ' backup_worker FAILED: ' . $e->getMessage() . PHP_EOL);
    exit(1);
}
