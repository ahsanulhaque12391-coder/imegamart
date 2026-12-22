<?php
/**
 * SMS/e-mail outbox worker, and the retries for Purchase events that Meta,
 * TikTok or GA4 did not accept — cPanel cron compatible, no Node and no Redis.
 *
 * Cron (every 5 minutes), with the .env path made explicit so the worker loads
 * the same configuration as web requests regardless of cron's working dir:
 *
 *   IMEGAMART_ENV_FILE=/home/USER/private/.env /usr/local/bin/php \
 *     /home/USER/public_html/../bin/sms_worker.php >> /home/USER/private/logs/sms_worker.log 2>&1
 *
 * Usage:
 *   php bin/sms_worker.php              dispatch due messages and Purchase retries
 *   php bin/sms_worker.php --reconcile  also poll delivery reports
 *   php bin/sms_worker.php --purge      also drop expired attempt/IP rows
 *   php bin/sms_worker.php --limit=25
 *
 * There is no public HTTP entry point for this worker by design.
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
require_once $apiDir . '/sms/SmsDispatcher.php';
require_once $apiDir . '/utils/order_guard.php';

$options = getopt('', ['limit::', 'reconcile', 'purge', 'once']);
$limit = isset($options['limit']) ? max(1, (int) $options['limit']) : 20;

$pdo = getDB();
$workerId = substr(gethostname() . '-' . getmypid(), 0, 64);

$counts = ['claimed' => 0, 'provider_accepted' => 0, 'retry_scheduled' => 0,
    'failed' => 0, 'unknown' => 0, 'suppressed' => 0, 'capped' => 0,
    'unconfigured' => 0, 'disabled' => 0, 'missing' => 0];

$claimed = smsClaimBatch($pdo, $workerId, $limit);
$counts['claimed'] = count($claimed);

foreach ($claimed as $id) {
    try {
        $status = outboxDispatchOne($pdo, $id);
        if (isset($counts[$status])) {
            $counts[$status]++;
        }
    } catch (Throwable $e) {
        // A crash must not leave the row leased forever; release it so the next
        // run can retry, and record why.
        smsMark($pdo, $id, [
            'status' => 'queued',
            'last_error' => substr('worker exception: ' . $e->getMessage(), 0, 500),
            'next_attempt_at' => dbAt($pdo, 300),
            'lease_owner' => null,
            'leased_until' => null,
        ]);
        serverLog('SMS worker exception on row ' . $id . ': ' . $e->getMessage(), 'ERROR');
    }
}

// Delivery reports become available roughly five minutes after acceptance.
if (isset($options['reconcile'])) {
    $due = $pdo->query(
        "SELECT id FROM sms_outbox
          WHERE status = 'provider_accepted'
            AND provider_tracking_id IS NOT NULL AND provider_tracking_id <> ''
            AND sent_at < (NOW() - INTERVAL 5 MINUTE)
          ORDER BY sent_at ASC LIMIT 50"
    )->fetchAll();
    foreach ($due as $row) {
        try {
            smsReconcileDelivery($pdo, (int) $row['id']);
        } catch (Throwable $e) {
            serverLog('DLR reconcile failed for row ' . $row['id'] . ': ' . $e->getMessage(), 'WARN');
        }
    }
    $counts['reconciled'] = count($due);
}

if (isset($options['purge'])) {
    $counts['attempts_purged'] = guardPurgeOldAttempts($pdo);
}

// A tracking problem must never stop the messages above, so it comes last and on its own.
try {
    require_once $apiDir . '/utils/server_tracking.php';
    require_once $apiDir . '/utils/purchase_events.php';
    $counts += purchaseRetryRun($pdo);
} catch (Throwable $e) {
    serverLog('Purchase retry failed: ' . $e->getMessage(), 'ERROR');
}

// Release leases that a previous crashed run never finished.
try {
    $pdo->exec(
        "UPDATE sms_outbox
            SET status = 'queued', lease_owner = NULL, leased_until = NULL
          WHERE status = 'processing' AND leased_until IS NOT NULL AND leased_until <= NOW()"
    );
} catch (PDOException $e) {
    /* next run retries */
}

// Never print secrets or message bodies.
echo date('c') . ' sms_worker ' . json_encode($counts) . PHP_EOL;
