<?php
/**
 * Admin SMS operations: status, settings, outbox log, safe retry, and a
 * controlled Test SMS action.
 *
 * There is deliberately no generic "send SMS to any number" endpoint, and no
 * field anywhere that accepts or reveals the MIM username or API key — those
 * live only in the private .env. The status payload reports presence booleans.
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/auth.php';
require_once __DIR__ . '/../middleware/rate_limit.php';
require_once __DIR__ . '/../utils/guard_schema.php';
require_once __DIR__ . '/../utils/order_guard.php';  // guardAudit(), guardConfig(), bdPhone*()
require_once __DIR__ . '/../sms/SmsDispatcher.php';
require_once __DIR__ . '/../utils/mail_transport.php';

$pdo = getDB();
guardSchemaApply($pdo);

$authUser = requireAdminUser(['admin', 'moderator']);
$adminId = (int) ($authUser['id'] ?? 0);
$isAdmin = ($authUser['role'] ?? '') === 'admin';

$method = $_SERVER['REQUEST_METHOD'];
$data = $method === 'POST' ? getInput() : [];
$action = strtolower(trim((string) ($data['action'] ?? $_GET['action'] ?? '')));

/** Explicit field allowlist for outbox rows — never expose the raw row. */
function smsProjectOutbox(array $row): array
{
    return [
        'id'          => (int) $row['id'],
        'orderId'     => (string) $row['order_id'],
        'event'       => (string) $row['event'],
        // Mask the middle of the number in listings.
        'recipient'   => preg_replace('/^(\d{5})\d{4}(\d{4})$/', '$1****$2', (string) $row['recipient']),
        'status'      => (string) $row['status'],
        'attempts'    => (int) $row['attempts'],
        'provider'    => (string) ($row['provider'] ?? ''),
        'messageId'   => (string) ($row['provider_message_id'] ?? ''),
        'trackingId'  => (string) ($row['provider_tracking_id'] ?? ''),
        'providerStatus' => (string) ($row['provider_status'] ?? ''),
        'lastError'   => (string) ($row['last_error'] ?? ''),
        'segments'    => $row['segments'] !== null ? (int) $row['segments'] : null,
        'encoding'    => (string) ($row['encoding'] ?? ''),
        'createdAt'   => (string) $row['created_at'],
        'sentAt'      => $row['sent_at'],
        'deliveredAt' => $row['delivered_at'],
    ];
}

if ($method === 'GET') {
    $view = strtolower(trim((string) ($_GET['view'] ?? 'status')));

    if ($view === 'status') {
        $status = smsConfigStatus($pdo);
        $settings = smsSettings($pdo);
        jsonResponse(['success' => true, 'data' => [
            // Configuration indicators only — never the username or key.
            'status'   => $status,
            'usage'    => smsUsageToday($pdo),
            'settings' => [
                'enabled'  => (bool) $settings['enabled'],
                'events'   => $settings['events'],
                'template_order_received' => $settings['template_order_received'],
                'daily_send_cap' => (int) $settings['daily_send_cap'],
                'daily_segment_cap' => (int) $settings['daily_segment_cap'],
                'max_attempts' => (int) $settings['max_attempts'],
            ],
            // Three-profile email health. Presence booleans and the public FROM
            // identity only — never a host password or username.
            'mail' => [
                'enabled'  => (bool) mailSettings($pdo)['enabled'],
                'events'   => mailSettings($pdo)['events'],
                'profiles' => mailAllProfileStatus(),
            ],
            'templatePreview' => (function () use ($pdo, $settings) {
                $sample = smsRenderOrderReceived($pdo, 'IM00000000', 1234);
                $est = smsEstimateSegments($sample);
                return ['text' => $sample, 'segments' => $est['segments'],
                    'encoding' => $est['encoding'], 'length' => $est['length']];
            })(),
        ]]);
    }

    if ($view === 'outbox') {
        $limit = min(200, max(1, (int) ($_GET['limit'] ?? 50)));
        $statusFilter = (string) ($_GET['status'] ?? '');
        $allowedStatus = ['queued', 'processing', 'provider_accepted', 'delivered', 'failed', 'suppressed', 'unknown'];
        if ($statusFilter !== '' && in_array($statusFilter, $allowedStatus, true)) {
            $stmt = $pdo->prepare("SELECT * FROM sms_outbox WHERE status = ? ORDER BY id DESC LIMIT $limit");
            $stmt->execute([$statusFilter]);
        } else {
            $stmt = $pdo->query("SELECT * FROM sms_outbox ORDER BY id DESC LIMIT $limit");
        }
        jsonResponse(['success' => true, 'data' => array_map('smsProjectOutbox', $stmt->fetchAll())]);
    }

    logAndError('Unknown view', 400);
}

if ($method !== 'POST') {
    logAndError('Method not allowed', 405);
}

if ($action === 'save_settings') {
    if (!$isAdmin) {
        logAndError('Admin role required', 403);
    }
    $current = smsSettings($pdo);
    $incoming = is_array($data['settings'] ?? null) ? $data['settings'] : [];
    // Credentials are NOT in this list and can never be set from the browser.
    $allowed = ['enabled', 'events', 'template_order_received', 'daily_send_cap',
        'daily_segment_cap', 'max_attempts', 'retry_backoff_seconds'];
    $next = $current;
    foreach ($allowed as $key) {
        if (array_key_exists($key, $incoming)) {
            $next[$key] = $incoming[$key];
        }
    }
    // Keep transactional templates free of marketing and keep the required prefix.
    $next['template_order_received'] = substr((string) $next['template_order_received'], 0, 480);
    // One credit per order: reject a template whose longest realistic render needs a second segment.
    $template = (string) $next['template_order_received'];
    $longest = str_replace(['{order_id}', '{total}'], ['IM0000000000000', '9,99,999'],
        strpos($template, 'I Mega Mart') === 0 ? $template : 'I Mega Mart: ' . ltrim($template));
    $estimate = smsEstimateSegments($longest);
    if ($estimate['segments'] > 1) {
        jsonResponse(['success' => false, 'error' => 'SMS-টি ১ ক্রেডিটের বেশি লাগবে (' . $estimate['encoding']
            . ', ' . $estimate['length'] . ' অক্ষর)। ইংরেজিতে ১৬০ বা বাংলায় ৭০ অক্ষরের মধ্যে রাখুন।'], 422);
    }

    $pdo->prepare(
        "INSERT INTO site_settings (setting_key, setting_value) VALUES ('sms_settings', ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)"
    )->execute([json_encode($next, JSON_UNESCAPED_UNICODE)]);

    guardAudit($pdo, $adminId, 'sms_save_settings', 'sms_settings',
        'enabled=' . (!empty($next['enabled']) ? '1' : '0'));
    jsonResponse(['success' => true]);
}

/**
 * Controlled Test SMS. Admin-only, rate limited, and sent only to a number the
 * admin types here. This is the ONLY path that can send to an arbitrary number,
 * and it is never exposed publicly.
 */
if ($action === 'test_send') {
    if (!$isAdmin) {
        logAndError('Admin role required', 403);
    }
    rateLimit('sms_test_send', 5, 3600);

    $canonical = bdPhoneCanonicalize((string) ($data['phone'] ?? ''));
    if (!$canonical['ok']) {
        jsonResponse(['success' => false, 'error' => bdPhoneFormatMessage()], 422);
    }
    // Refuse the documentation's example numbers outright.
    if (bdPhoneSuspiciousPattern($canonical['local'], guardConfig($pdo)) !== '') {
        jsonResponse(['success' => false,
            'error' => 'টেস্টের জন্য একটি বাস্তব, সচল নম্বর ব্যবহার করুন।'], 422);
    }

    $provider = smsResolveProvider($pdo);
    if ($provider === null) {
        jsonResponse(['success' => false,
            'error' => 'SMS চালু নেই অথবা .env ফাইলে MIM তথ্য পাওয়া যায়নি।',
            'status' => smsConfigStatus($pdo)], 409);
    }

    $message = 'I Mega Mart: টেস্ট বার্তা। কোনো পদক্ষেপ নেওয়ার প্রয়োজন নেই।';
    $result = $provider->send($canonical['msisdn'], $message);
    $est = smsEstimateSegments($message);

    guardAudit($pdo, $adminId, 'sms_test_send', substr($canonical['local'], 0, 20), 'result=' . $result->status);

    if ($result->status === 'provider_accepted') {
        smsRecordUsage($pdo, $result->segments);
    }

    jsonResponse(['success' => $result->status === 'provider_accepted', 'data' => [
        'status'     => $result->status,
        'messageId'  => $result->messageId,
        'trackingId' => $result->trackingId,
        // Provider errors are already redacted inside the adapter.
        'error'      => $result->error,
        'segments'   => $est['segments'],
        'encoding'   => $est['encoding'],
    ]]);
}

/** Re-queue a failed row. Never offered for `unknown` — that could duplicate. */
if ($action === 'retry') {
    $id = (int) ($data['id'] ?? 0);
    $stmt = $pdo->prepare("SELECT id, status FROM sms_outbox WHERE id = ? LIMIT 1");
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) {
        logAndError('Outbox row not found', 404);
    }
    if ($row['status'] === 'unknown') {
        jsonResponse(['success' => false,
            'error' => 'এই বার্তাটির ফলাফল অনিশ্চিত। ডেলিভারি রিপোর্ট যাচাই করে তবেই সিদ্ধান্ত নিন — সরাসরি আবার পাঠালে গ্রাহক দুইবার বার্তা পেতে পারেন।',
            'code' => 'unknown_requires_manual_resolution'], 409);
    }
    if (!in_array($row['status'], ['failed', 'suppressed'], true)) {
        jsonResponse(['success' => false, 'error' => 'শুধু failed বার্তা আবার চেষ্টা করা যায়।'], 409);
    }
    smsMark($pdo, $id, ['status' => 'queued', 'attempts' => 0, 'next_attempt_at' => dbNow($pdo),
        'last_error' => null, 'lease_owner' => null, 'leased_until' => null]);
    guardAudit($pdo, $adminId, 'sms_retry', (string) $id, '');
    jsonResponse(['success' => true]);
}

/** Resolve an `unknown` row by asking the provider for its delivery report. */
if ($action === 'reconcile') {
    $id = (int) ($data['id'] ?? 0);
    $outcome = smsReconcileDelivery($pdo, $id);
    guardAudit($pdo, $adminId, 'sms_reconcile', (string) $id, $outcome);
    jsonResponse(['success' => true, 'outcome' => $outcome]);
}

/** Mark an `unknown` row resolved by hand, after the admin checked the panel. */
if ($action === 'resolve_unknown') {
    if (!$isAdmin) {
        logAndError('Admin role required', 403);
    }
    $id = (int) ($data['id'] ?? 0);
    $resolution = in_array(($data['resolution'] ?? ''), ['delivered', 'failed'], true) ? $data['resolution'] : '';
    if ($resolution === '') {
        logAndError('resolution must be delivered or failed', 400);
    }
    smsMark($pdo, $id, ['status' => $resolution === 'delivered' ? 'delivered' : 'failed',
        'last_error' => 'manually resolved by admin']);
    guardAudit($pdo, $adminId, 'sms_resolve_unknown', (string) $id, $resolution);
    jsonResponse(['success' => true]);
}

/**
 * Verify one SMTP profile: real connect + TLS + AUTH, then QUIT. Sends nothing.
 * Returns a stage and a category, never any configuration value.
 */
if ($action === 'mail_health') {
    if (!$isAdmin) {
        logAndError('Admin role required', 403);
    }
    rateLimit('mail_health_check', 10, 600);

    $profile = in_array(($data['profile'] ?? ''), MAIL_PROFILES, true) ? $data['profile'] : '';
    if ($profile === '') {
        logAndError('profile must be customer, admin or order', 400);
    }

    $result = mailProfileHealthCheck($profile);
    guardAudit($pdo, $adminId, 'mail_health', $profile, 'stage=' . $result['stage']);

    jsonResponse(['success' => (bool) $result['ok'], 'data' => [
        'profile' => $profile,
        'stage'   => $result['stage'],
        'error'   => $result['error'],
        'status'  => mailProfileStatus($profile),
    ]]);
}

if ($action === 'save_mail_settings') {
    if (!$isAdmin) {
        logAndError('Admin role required', 403);
    }
    $current = mailSettings($pdo);
    $incoming = is_array($data['settings'] ?? null) ? $data['settings'] : [];
    // SMTP credentials are NOT in this list and can never be set from a browser.
    foreach (['enabled', 'events', 'max_attempts', 'retry_backoff_seconds'] as $key) {
        if (array_key_exists($key, $incoming)) {
            $current[$key] = $incoming[$key];
        }
    }
    $pdo->prepare(
        "INSERT INTO site_settings (setting_key, setting_value) VALUES ('mail_settings', ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)"
    )->execute([json_encode($current, JSON_UNESCAPED_UNICODE)]);
    guardAudit($pdo, $adminId, 'mail_save_settings', 'mail_settings',
        'enabled=' . (!empty($current['enabled']) ? '1' : '0'));
    jsonResponse(['success' => true]);
}

logAndError('Unknown action', 400);
