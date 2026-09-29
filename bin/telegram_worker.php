<?php
/**
 * Telegram + checkout-lead worker — cPanel cron, no Node, no webhook, no polling.
 *
 * Every minute (recommended), with the .env path explicit:
 *   * * * * * IMEGAMART_ENV_FILE=/home/USER/private/.env /usr/local/bin/php \
 *       /home/USER/bin/telegram_worker.php >> /home/USER/private/logs/telegram_worker.log 2>&1
 *
 * Each run:
 *   1. turns drafts idle past the threshold into ONE lead event each,
 *   2. applies retention (removes old unconverted draft data, cancels its jobs),
 *   3. dispatches due Telegram deliveries (leased, fair per destination),
 *   4. edits delivered lead messages whose lead has converted,
 *   5. returns abandoned leases to the queue.
 * It never touches sms_outbox; the SMS/email worker never touches these tables.
 * Prints counts only — never tokens, chat contents or customer data.
 *
 *   php bin/telegram_worker.php [--limit=20]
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
require_once $apiDir . '/utils/telegram_schema.php';
require_once $apiDir . '/utils/checkout_leads.php';

$options = getopt('', ['limit::']);
$limit = isset($options['limit']) ? max(1, min(100, (int) $options['limit'])) : 20;

$pdo = getDB();
telegramSchemaEnsure($pdo);
$workerId = substr('tg-' . gethostname() . '-' . getmypid(), 0, 64);
$settings = leadSettings($pdo);

$counts = ['leads' => 0, 'lead_blocked' => 0, 'expired' => 0, 'claimed' => 0];
$scan = leadScanIdle($pdo, $settings['idleMinutes']);
$counts['leads'] = $scan['leads'];
$counts['lead_blocked'] = $scan['blocked'];
$counts['expired'] = leadExpire($pdo, $settings['retentionDays']);

$claimed = telegramClaimBatch($pdo, $workerId, $limit);
$counts['claimed'] = count($claimed);
foreach ($claimed as $id) {
    try {
        $status = telegramDispatchOne($pdo, $id, $workerId);
        $counts[$status] = ($counts[$status] ?? 0) + 1;
    } catch (Throwable $e) {
        // Release this one delivery; the others in the batch continue.
        $pdo->prepare("UPDATE telegram_deliveries SET status = 'retry', next_attempt_at = ?, lease_owner = NULL, leased_until = NULL,
                              last_error = ? WHERE id = ? AND lease_owner = ?")
            ->execute([leadAt(dbNow($pdo), 300), substr('worker exception: ' . telegramRedact($e->getMessage()), 0, 300), $id, $workerId]);
        serverLog('Telegram worker exception on delivery ' . $id . ': ' . telegramRedact($e->getMessage()), 'ERROR');
    }
}

foreach (telegramProcessEdits($pdo, $workerId) as $key => $value) {
    $counts['edit_' . $key] = $value;
}
telegramReleaseStaleLeases($pdo);

try {
    $pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES ('telegram_worker_heartbeat', ?)
                   ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)")
        ->execute([json_encode(['at' => dbNow($pdo), 'counts' => $counts])]);
} catch (PDOException $e) {
    /* heartbeat is informational */
}

echo date('c') . ' telegram_worker ' . json_encode($counts) . PHP_EOL;
