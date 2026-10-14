<?php
/**
 * Durable SMS outbox + guarded dispatcher.
 *
 * Enqueue happens inside the order transaction, so a message exists if and only
 * if the order was durably committed. Dispatch is attempted immediately after
 * commit, and the cPanel cron worker sweeps anything that attempt missed.
 *
 * Guarantees we actually make (and the ones we do not):
 *  - One queued row per (order_id, event, channel) — enforced by a unique key.
 *  - A row is claimed by exactly one worker at a time via a lease.
 *  - Eligibility is re-checked immediately before handing a message to the
 *    provider, so a cancelled/blocked order never receives a stale message.
 *  - We do NOT promise exactly-once delivery across an external gateway. An
 *    uncertain result becomes `unknown` and waits for a human or a DLR lookup.
 */
require_once __DIR__ . '/SmsProvider.php';
require_once __DIR__ . '/../utils/env.php';
require_once __DIR__ . '/../utils/logger.php';
require_once __DIR__ . '/../utils/phone.php';
require_once __DIR__ . '/../utils/db_time.php';
require_once __DIR__ . '/../utils/mail_transport.php';
require_once __DIR__ . '/../utils/mail_templates.php';

const SMS_EVENT_ORDER_RECEIVED = 'order_received';

const CHANNEL_SMS = 'sms';
const CHANNEL_EMAIL = 'email';

/** Lower number = dispatched first. Account security beats routine notices. */
const MAIL_PRIORITY_SECURITY = 1;
const MAIL_PRIORITY_ROUTINE = 5;

/** Order states that must never receive a queued confirmation message. */
const SMS_INELIGIBLE_ORDER_STATUS = ['cancelled', 'rejected', 'blocked', 'refunded', 'failed'];

/** Non-secret, admin-editable SMS settings (site_settings key `sms_settings`). */
function smsSettings(PDO $pdo): array
{
    // Memoised per request. The generation lets the test harness start each
    // suite from the database again; production never changes it.
    static $cache = null;
    static $generation = null;
    $current = $GLOBALS['__imm_settings_generation'] ?? 0;
    if ($cache !== null && $generation === $current) {
        return $cache;
    }
    $generation = $current;

    $defaults = [
        'enabled'            => false,   // live sending stays OFF until released
        'events'             => ['order_received' => true],
        // English on purpose: GSM-7 fits 160 characters in one credit, Bangla (UCS-2) only 70.
        'template_order_received' =>
            "I Mega Mart\nOrder #{order_id} received.\nTotal: Tk {total}\nWe will call you to confirm.\nThank you!",
        'daily_send_cap'     => 500,
        'daily_segment_cap'  => 1500,
        'max_attempts'       => 5,
        'retry_backoff_seconds' => [60, 300, 900, 3600],
    ];

    try {
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'sms_settings'");
        $stmt->execute();
        $row = $stmt->fetch();
        if ($row && is_string($row['setting_value'])) {
            $saved = json_decode($row['setting_value'], true);
            if (is_array($saved)) {
                $defaults = array_merge($defaults, $saved);
            }
        }
    } catch (PDOException $e) {
        /* defaults keep sending disabled, which is the safe direction */
    }

    $cache = $defaults;
    return $cache;
}

/**
 * Build the live provider, or null when credentials are missing.
 * Missing secrets must disable SMS cleanly, never break checkout.
 */
function smsResolveProvider(PDO $pdo): ?SmsProvider
{
    // Tests and local development inject a mock instead of touching the network.
    if (isset($GLOBALS['__sms_provider_override']) && $GLOBALS['__sms_provider_override'] instanceof SmsProvider) {
        return $GLOBALS['__sms_provider_override'];
    }

    $settings = smsSettings($pdo);
    if (empty($settings['enabled'])) {
        return null;
    }

    $userName = envGet('MIM_SMS_USERNAME');
    $apiKey   = envGet('MIM_SMS_API_KEY');
    $sender   = envGet('MIM_SMS_SENDER');
    if ($userName === null || $apiKey === null || $sender === null) {
        return null;
    }

    return new MimSmsProvider($userName, $apiKey, $sender, envGet('MIM_SMS_BASE_URL'), envInt('MIM_SMS_TIMEOUT', 20));
}

/** Human-readable, non-secret configuration status for the admin panel. */
function smsConfigStatus(PDO $pdo): array
{
    $settings = smsSettings($pdo);
    $presence = envPresence(['MIM_SMS_USERNAME', 'MIM_SMS_API_KEY', 'MIM_SMS_SENDER']);
    $configured = $presence['MIM_SMS_USERNAME'] && $presence['MIM_SMS_API_KEY'] && $presence['MIM_SMS_SENDER'];

    return [
        'enabled'        => (bool) $settings['enabled'],
        'credentials'    => [
            'username' => $presence['MIM_SMS_USERNAME'],
            'apiKey'   => $presence['MIM_SMS_API_KEY'],
            'sender'   => $presence['MIM_SMS_SENDER'],
        ],
        'configured'     => $configured,
        'envFileLoaded'  => envSourcePath() !== null,
        'permissionWarning' => envCheckPermissions(),
        'provider'       => 'mimsms',
        'liveSending'    => $configured && (bool) $settings['enabled'],
    ];
}

/** Render the transactional template from server-side values only. */
function smsRenderOrderReceived(PDO $pdo, string $orderId, float $serverTotal): string
{
    $settings = smsSettings($pdo);
    $template = (string) $settings['template_order_received'];

    // Keep the non-masking prefix intact even if an admin edits the template.
    if (strpos($template, 'I Mega Mart') !== 0) {
        $template = 'I Mega Mart: ' . ltrim($template);
    }

    // Bounded, plain substitution: an order id is alphanumeric and the total is
    // a number we computed, so neither can inject template syntax.
    $safeOrderId = preg_replace('/[^A-Za-z0-9\-]/', '', $orderId) ?? '';
    $safeTotal = number_format($serverTotal, 0, '.', ',');

    return str_replace(
        ['{order_id}', '{total}'],
        [$safeOrderId, $safeTotal],
        $template
    );
}

/**
 * Queue one message. MUST be called inside the order transaction.
 * Returns the outbox row id, or 0 when the event is disabled/duplicate.
 */
function smsEnqueue(PDO $pdo, string $orderId, string $event, string $msisdn, string $message): int
{
    $settings = smsSettings($pdo);
    if (empty($settings['events'][$event])) {
        return 0;
    }
    if (!preg_match('/^8801[3-9]\d{8}$/', $msisdn)) {
        return 0;
    }

    try {
        $stmt = $pdo->prepare(
            "INSERT INTO sms_outbox (order_id, event, channel, recipient, message, status, max_attempts, next_attempt_at)
             VALUES (?, ?, 'sms', ?, ?, 'queued', ?, NOW())"
        );
        $stmt->execute([$orderId, $event, $msisdn, $message, (int) $settings['max_attempts']]);
        return (int) $pdo->lastInsertId();
    } catch (PDOException $e) {
        // Unique key hit => already queued for this order+event. That is the
        // duplicate-suppression working, not an error.
        if ($e->getCode() === '23000') {
            return 0;
        }
        throw $e;
    }
}

/** Claim up to $limit due rows for this worker with a time-bounded lease. */
function smsClaimBatch(PDO $pdo, string $workerId, int $limit = 10, int $leaseSeconds = 120): array
{
    $claimed = [];
    try {
        $select = $pdo->prepare(
            "SELECT id FROM sms_outbox
              WHERE status IN ('queued', 'processing')
                AND (next_attempt_at IS NULL OR next_attempt_at <= NOW())
                AND (leased_until IS NULL OR leased_until <= NOW())
              ORDER BY priority ASC, id ASC
              LIMIT " . max(1, (int) $limit)
        );
        $select->execute();
        $ids = array_column($select->fetchAll(), 'id');

        // A bound parameter inside INTERVAL evaluates as 0 under native prepared
        // statements, which would hand every worker a already-expired lease.
        $lease = max(10, (int) $leaseSeconds);
        $claim = $pdo->prepare(
            "UPDATE sms_outbox
                SET status = 'processing', lease_owner = ?, leased_until = (NOW() + INTERVAL $lease SECOND)
              WHERE id = ? AND (leased_until IS NULL OR leased_until <= NOW())"
        );
        foreach ($ids as $id) {
            $claim->execute([$workerId, $id]);
            if ($claim->rowCount() === 1) {
                $claimed[] = (int) $id;
            }
        }
    } catch (PDOException $e) {
        serverLog('SMS claim failed: ' . $e->getMessage(), 'WARN');
    }
    return $claimed;
}

/**
 * Is this order still entitled to its queued message?
 * Re-read at dispatch time, not at enqueue time.
 */
function smsOrderStillEligible(PDO $pdo, string $orderId): bool
{
    try {
        $stmt = $pdo->prepare("SELECT status FROM orders WHERE order_id = ? LIMIT 1");
        $stmt->execute([$orderId]);
        $row = $stmt->fetch();
        if (!$row) {
            return false;
        }
        return !in_array(strtolower((string) $row['status']), SMS_INELIGIBLE_ORDER_STATUS, true);
    } catch (PDOException $e) {
        return false;
    }
}

/** Today's usage against the configured caps. */
function smsUsageToday(PDO $pdo): array
{
    try {
        $stmt = $pdo->prepare("SELECT sent_count, segment_count FROM sms_daily_usage WHERE usage_day = CURDATE()");
        $stmt->execute();
        $row = $stmt->fetch();
        return [
            'sent' => (int) ($row['sent_count'] ?? 0),
            'segments' => (int) ($row['segment_count'] ?? 0),
        ];
    } catch (PDOException $e) {
        return ['sent' => 0, 'segments' => 0];
    }
}

function smsRecordUsage(PDO $pdo, int $segments): void
{
    try {
        $stmt = $pdo->prepare(
            "INSERT INTO sms_daily_usage (usage_day, sent_count, segment_count)
             VALUES (CURDATE(), 1, ?)
             ON DUPLICATE KEY UPDATE sent_count = sent_count + 1, segment_count = segment_count + VALUES(segment_count)"
        );
        $stmt->execute([max(1, $segments)]);
    } catch (PDOException $e) {
        /* accounting only */
    }
}

function smsMark(PDO $pdo, int $id, array $fields): void
{
    $allowed = ['status', 'attempts', 'next_attempt_at', 'provider', 'provider_message_id',
        'provider_tracking_id', 'provider_status', 'last_error', 'segments', 'encoding',
        'sent_at', 'delivered_at', 'lease_owner', 'leased_until', 'mail_profile', 'subject',
        'body_text', 'priority'];
    $sets = [];
    $params = [];
    foreach ($fields as $key => $value) {
        if (!in_array($key, $allowed, true)) {
            continue;
        }
        $sets[] = "`$key` = ?";
        $params[] = $value;
    }
    if ($sets === []) {
        return;
    }
    $params[] = $id;
    try {
        $pdo->prepare('UPDATE sms_outbox SET ' . implode(', ', $sets) . ' WHERE id = ?')->execute($params);
    } catch (PDOException $e) {
        serverLog('SMS mark failed: ' . $e->getMessage(), 'WARN');
    }
}

/**
 * Dispatch one claimed row. Returns the resulting status string.
 */
function smsDispatchOne(PDO $pdo, int $id): string
{
    $stmt = $pdo->prepare("SELECT * FROM sms_outbox WHERE id = ? LIMIT 1");
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) {
        return 'missing';
    }

    // ── Re-check eligibility right before sending ──
    if (!smsOrderStillEligible($pdo, (string) $row['order_id'])) {
        smsMark($pdo, $id, [
            'status' => 'suppressed',
            'last_error' => 'order no longer eligible at dispatch time',
            'lease_owner' => null,
            'leased_until' => null,
        ]);
        return 'suppressed';
    }

    $settings = smsSettings($pdo);
    $usage = smsUsageToday($pdo);
    if ($usage['sent'] >= (int) $settings['daily_send_cap']
        || $usage['segments'] >= (int) $settings['daily_segment_cap']) {
        // Hold, do not fail: tomorrow's worker will pick it up.
        smsMark($pdo, $id, [
            'status' => 'queued',
            'last_error' => 'daily cap reached',
            'next_attempt_at' => dbTomorrowEarly($pdo),
            'lease_owner' => null,
            'leased_until' => null,
        ]);
        return 'capped';
    }

    $provider = smsResolveProvider($pdo);
    if ($provider === null) {
        smsMark($pdo, $id, [
            'status' => 'queued',
            'last_error' => 'SMS disabled or credentials missing',
            'next_attempt_at' => dbAt($pdo, 3600),
            'lease_owner' => null,
            'leased_until' => null,
        ]);
        return 'unconfigured';
    }

    $attempts = (int) $row['attempts'] + 1;
    $result = $provider->send((string) $row['recipient'], (string) $row['message']);

    $base = [
        'attempts' => $attempts,
        'provider' => $provider->name(),
        'segments' => $result->segments,
        'encoding' => $result->encoding,
        'lease_owner' => null,
        'leased_until' => null,
    ];

    switch ($result->status) {
        case 'provider_accepted':
            smsMark($pdo, $id, array_merge($base, [
                'status' => 'provider_accepted',
                'provider_message_id' => $result->messageId,
                'provider_tracking_id' => $result->trackingId,
                'provider_status' => 'accepted',
                'last_error' => null,
                'sent_at' => dbNow($pdo),
                'next_attempt_at' => null,
            ]));
            smsRecordUsage($pdo, $result->segments);
            return 'provider_accepted';

        case 'retryable':
            $backoff = $settings['retry_backoff_seconds'];
            $delay = (int) ($backoff[min($attempts - 1, count($backoff) - 1)] ?? 3600);
            $final = $attempts >= (int) $row['max_attempts'];
            smsMark($pdo, $id, array_merge($base, [
                'status' => $final ? 'failed' : 'queued',
                'last_error' => substr($result->error, 0, 500),
                'next_attempt_at' => $final ? null : dbAt($pdo, $delay),
            ]));
            return $final ? 'failed' : 'retry_scheduled';

        case 'unknown':
            // Acceptance is genuinely uncertain. Never auto-retry: that risks a
            // duplicate SMS to a real customer. A human resolves it, or a DLR
            // lookup does once we have a tracking id.
            smsMark($pdo, $id, array_merge($base, [
                'status' => 'unknown',
                'last_error' => substr($result->error, 0, 500),
                'next_attempt_at' => null,
            ]));
            return 'unknown';

        default:
            smsMark($pdo, $id, array_merge($base, [
                'status' => 'failed',
                'last_error' => substr($result->error, 0, 500),
                'next_attempt_at' => null,
            ]));
            return 'failed';
    }
}

/**
 * Best-effort dispatch straight after an order commits. Any failure here is
 * swallowed: the order is already accepted and cron will retry.
 */
function smsDispatchNow(PDO $pdo, int $outboxId): void
{
    if ($outboxId <= 0) {
        return;
    }
    try {
        $claim = $pdo->prepare(
            "UPDATE sms_outbox
                SET status = 'processing', lease_owner = 'inline', leased_until = (NOW() + INTERVAL 120 SECOND)
              WHERE id = ? AND status = 'queued' AND (leased_until IS NULL OR leased_until <= NOW())"
        );
        $claim->execute([$outboxId]);
        if ($claim->rowCount() === 1) {
            smsDispatchOne($pdo, $outboxId);
        }
    } catch (Throwable $e) {
        serverLog('Inline SMS dispatch failed (cron will retry): ' . $e->getMessage(), 'WARN');
    }
}

/** Reconcile one accepted message against the provider's delivery report. */
function smsReconcileDelivery(PDO $pdo, int $id): string
{
    $stmt = $pdo->prepare("SELECT * FROM sms_outbox WHERE id = ? LIMIT 1");
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row || (string) $row['provider_tracking_id'] === '') {
        return 'no_tracking_id';
    }

    $provider = smsResolveProvider($pdo);
    if ($provider === null) {
        return 'unconfigured';
    }

    $dlr = $provider->deliveryReport((string) $row['recipient'], (string) $row['provider_tracking_id']);
    if (empty($dlr['ok'])) {
        return 'dlr_unavailable';
    }

    $operatorStatus = strtoupper((string) ($dlr['operatorStatus'] ?? ''));
    if ($operatorStatus === 'DELIVERED') {
        smsMark($pdo, $id, [
            'status' => 'delivered',
            'provider_status' => $operatorStatus,
            'delivered_at' => dbNow($pdo),
        ]);
        return 'delivered';
    }

    smsMark($pdo, $id, ['provider_status' => substr($operatorStatus, 0, 40)]);
    return 'pending';
}

// ─────────────────────────────────────────────────────────────────────────────
// Email channel. Shares the outbox, the leases and the worker, but has its own
// eligibility, settings and retries — an SMS failure never affects an email and
// vice versa.
// ─────────────────────────────────────────────────────────────────────────────

/** Non-secret, admin-editable email settings (site_settings key `mail_settings`). */
function mailSettings(PDO $pdo): array
{
    static $cache = null;
    if ($cache !== null) {
        return $cache;
    }

    $defaults = [
        'enabled' => false,   // live sending stays OFF until an operator releases it
        'events'  => [
            'order_received'          => true,
            'order_confirmed'         => false,
            'customer_verify'         => true,
            'customer_password_reset' => true,
            'admin_password_reset'    => true,
            'admin_security_notice'   => true,
        ],
        'max_attempts' => 5,
        'retry_backoff_seconds' => [120, 600, 1800, 7200],
    ];

    try {
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'mail_settings'");
        $stmt->execute();
        $row = $stmt->fetch();
        if ($row && is_string($row['setting_value'])) {
            $saved = json_decode($row['setting_value'], true);
            if (is_array($saved)) {
                $defaults = array_merge($defaults, $saved);
            }
        }
    } catch (PDOException $e) {
        /* defaults keep sending disabled, which is the safe direction */
    }

    $cache = $defaults;
    return $cache;
}

/**
 * Queue one email. Safe to call inside the order transaction.
 *
 * @param string $reference order id, or "acct:<id>" for account mail
 * @return int outbox row id, or 0 when disabled / duplicate / invalid
 */
function mailEnqueue(
    PDO $pdo,
    string $reference,
    string $event,
    string $toAddress,
    array $rendered,
    int $priority = MAIL_PRIORITY_ROUTINE
): int {
    $settings = mailSettings($pdo);
    if (empty($settings['events'][$event])) {
        return 0;
    }
    if (!mailValidAddress($toAddress)) {
        return 0;
    }

    try {
        $stmt = $pdo->prepare(
            "INSERT INTO sms_outbox
                (order_id, event, channel, recipient, message, body_text, subject, mail_profile,
                 priority, status, max_attempts, next_attempt_at)
             VALUES (?, ?, 'email', ?, ?, ?, ?, ?, ?, 'queued', ?, NOW())"
        );
        $stmt->execute([
            $reference,
            $event,
            $toAddress,
            (string) $rendered['html'],
            (string) $rendered['text'],
            mb_substr((string) $rendered['subject'], 0, 250),
            mailProfileForEvent($event),
            $priority,
            (int) $settings['max_attempts'],
        ]);
        return (int) $pdo->lastInsertId();
    } catch (PDOException $e) {
        // Unique (reference, event, channel) hit — already queued. Not an error.
        if ($e->getCode() === '23000') {
            return 0;
        }
        throw $e;
    }
}

/**
 * Is this email still entitled to go out?
 *
 * Order mail follows the order status. Account mail ("acct:*") has no order to
 * consult and stays eligible: a password reset must not be cancelled by an
 * unrelated order state.
 */
function mailStillEligible(PDO $pdo, string $reference, string $event): bool
{
    if (strncmp($reference, 'acct:', 5) === 0) {
        return true;
    }
    return smsOrderStillEligible($pdo, $reference);
}

/** Dispatch one claimed email row. Returns the resulting status string. */
function mailDispatchOne(PDO $pdo, int $id): string
{
    $stmt = $pdo->prepare("SELECT * FROM sms_outbox WHERE id = ? AND channel = 'email' LIMIT 1");
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) {
        return 'missing';
    }

    if (!mailStillEligible($pdo, (string) $row['order_id'], (string) $row['event'])) {
        smsMark($pdo, $id, [
            'status' => 'suppressed',
            'last_error' => 'no longer eligible at dispatch time',
            'lease_owner' => null, 'leased_until' => null,
        ]);
        return 'suppressed';
    }

    $settings = mailSettings($pdo);
    if (empty($settings['enabled'])) {
        smsMark($pdo, $id, [
            'status' => 'queued',
            'last_error' => 'email sending disabled',
            'next_attempt_at' => dbAt($pdo, 3600),
            'lease_owner' => null, 'leased_until' => null,
        ]);
        return 'disabled';
    }

    $profile = (string) ($row['mail_profile'] ?: mailProfileForEvent((string) $row['event']));
    $profileStatus = mailProfileStatus($profile);
    if (!$profileStatus['configured']) {
        // Missing SMTP details park the message; they never fail a saved order.
        smsMark($pdo, $id, [
            'status' => 'queued',
            'last_error' => 'SMTP profile not configured: ' . implode(', ', $profileStatus['missing']),
            'next_attempt_at' => dbAt($pdo, 3600),
            'lease_owner' => null, 'leased_until' => null,
        ]);
        return 'unconfigured';
    }

    $attempts = (int) $row['attempts'] + 1;
    $result = mailSendVia(
        $profile,
        (string) $row['recipient'],
        '',
        (string) $row['subject'],
        (string) $row['message'],
        (string) ($row['body_text'] ?? '')
    );

    $base = [
        'attempts' => $attempts,
        'provider' => 'smtp:' . $profile,
        'lease_owner' => null,
        'leased_until' => null,
    ];

    switch ($result->status) {
        case 'accepted':
            smsMark($pdo, $id, array_merge($base, [
                // provider_accepted, never delivered: an SMTP handoff is not an inbox.
                'status' => 'provider_accepted',
                'provider_message_id' => mb_substr($result->messageId, 0, 80),
                'provider_status' => 'smtp_accepted',
                'last_error' => null,
                'sent_at' => dbNow($pdo),
                'next_attempt_at' => null,
            ]));
            return 'provider_accepted';

        case 'retryable':
            $backoff = $settings['retry_backoff_seconds'];
            $delay = (int) ($backoff[min($attempts - 1, count($backoff) - 1)] ?? 7200);
            $final = $attempts >= (int) $row['max_attempts'];
            smsMark($pdo, $id, array_merge($base, [
                'status' => $final ? 'failed' : 'queued',
                'last_error' => mb_substr($result->error, 0, 500),
                'next_attempt_at' => $final ? null : dbAt($pdo, $delay),
            ]));
            return $final ? 'failed' : 'retry_scheduled';

        case 'unknown':
            // The server never acknowledged after DATA. Resending could duplicate.
            smsMark($pdo, $id, array_merge($base, [
                'status' => 'unknown',
                'last_error' => mb_substr($result->error, 0, 500),
                'next_attempt_at' => null,
            ]));
            return 'unknown';

        default:
            smsMark($pdo, $id, array_merge($base, [
                'status' => 'failed',
                'last_error' => mb_substr($result->error, 0, 500),
                'next_attempt_at' => null,
            ]));
            return 'failed';
    }
}

/** Route a claimed row to the dispatcher for its channel. */
function outboxDispatchOne(PDO $pdo, int $id): string
{
    $stmt = $pdo->prepare("SELECT channel FROM sms_outbox WHERE id = ? LIMIT 1");
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) {
        return 'missing';
    }
    return ((string) $row['channel'] === CHANNEL_EMAIL)
        ? mailDispatchOne($pdo, $id)
        : smsDispatchOne($pdo, $id);
}

/** Best-effort immediate email dispatch after commit; cron recovers the rest. */
function mailDispatchNow(PDO $pdo, int $outboxId): void
{
    if ($outboxId <= 0) {
        return;
    }
    try {
        $claim = $pdo->prepare(
            "UPDATE sms_outbox
                SET status = 'processing', lease_owner = 'inline', leased_until = (NOW() + INTERVAL 120 SECOND)
              WHERE id = ? AND status = 'queued' AND (leased_until IS NULL OR leased_until <= NOW())"
        );
        $claim->execute([$outboxId]);
        if ($claim->rowCount() === 1) {
            mailDispatchOne($pdo, $outboxId);
        }
    } catch (Throwable $e) {
        serverLog('Inline email dispatch failed (cron will retry): ' . $e->getMessage(), 'WARN');
    }
}
