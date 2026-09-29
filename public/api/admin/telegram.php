<?php
/**
 * Admin Telegram integration (Admin → Order Guard & SMS → Telegram).
 *
 * The private .env REGISTERS bot profiles and destinations; this screen only
 * ACTIVATES registered destinations and chooses their events. No field here
 * accepts a token, chat id or URL, and no response contains a token — not even
 * a prefix. Changes are audited without credentials or message bodies.
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/auth.php';
require_once __DIR__ . '/../middleware/rate_limit.php';
require_once __DIR__ . '/../utils/guard_schema.php';
require_once __DIR__ . '/../utils/order_guard.php';
require_once __DIR__ . '/../utils/telegram_schema.php';
require_once __DIR__ . '/../utils/checkout_leads.php';

$pdo = getDB();
guardSchemaApply($pdo);
telegramSchemaEnsure($pdo);

$authUser = requireAdminUser(['admin', 'moderator']);
$adminId = (int) ($authUser['id'] ?? 0);
$isAdmin = ($authUser['role'] ?? '') === 'admin';

$method = $_SERVER['REQUEST_METHOD'];
$data = $method === 'POST' ? getInput() : [];
$action = strtolower(trim((string) ($data['action'] ?? $_GET['action'] ?? '')));

/** Enough of a chat id to recognise it, not a copy of it. */
function tgMaskChat(string $chatId): string
{
    return strlen($chatId) <= 6 ? $chatId : substr($chatId, 0, 4) . '…' . substr($chatId, -3);
}

function tgDeliveryView(PDO $pdo, int $limit): array
{
    $stmt = $pdo->prepare(
        "SELECT d.id, d.dest_alias, d.bot_alias, d.status, d.result, d.attempts, d.edit_status, d.last_error,
                d.created_at, d.sent_at, e.event_type, e.order_id, a.lead_ref
           FROM telegram_deliveries d
           JOIN telegram_events e ON e.id = d.event_id
           LEFT JOIN checkout_attempts a ON a.id = e.attempt_id
          ORDER BY d.id DESC LIMIT " . max(1, min(200, $limit))
    );
    $stmt->execute();
    return array_map(static function (array $r): array {
        return [
            'id' => (int) $r['id'],
            'eventType' => $r['event_type'],
            'reference' => $r['event_type'] === 'order_confirmed' ? (string) $r['order_id'] : ($r['event_type'] === 'lead' ? (string) $r['lead_ref'] : 'test'),
            'destination' => $r['dest_alias'],
            'bot' => $r['bot_alias'],
            'status' => $r['status'],
            'result' => (string) ($r['result'] ?? ''),
            'attempts' => (int) $r['attempts'],
            'editStatus' => (string) ($r['edit_status'] ?? ''),
            'lastError' => telegramRedact((string) ($r['last_error'] ?? '')),
            'createdAt' => $r['created_at'],
            'sentAt' => $r['sent_at'],
        ];
    }, $stmt->fetchAll(PDO::FETCH_ASSOC));
}

if ($method === 'GET') {
    $view = strtolower((string) ($_GET['view'] ?? 'status'));
    if ($view === 'deliveries') {
        jsonResponse(['success' => true, 'data' => tgDeliveryView($pdo, (int) ($_GET['limit'] ?? 50))]);
    }

    $registry = telegramRegistry();
    $botRows = telegramBotRows($pdo);
    $bots = [];
    foreach ($registry['bots'] as $alias => $bot) {
        $row = $botRows[$alias] ?? [];
        $bots[] = [
            'alias' => $alias,
            'registryStatus' => $bot['status'],
            'tokenPresent' => $bot['tokenPresent'],
            'expectedUsername' => $bot['expectedUsername'],
            'verifiedUsername' => (string) ($row['username'] ?? ''),
            'botId' => (string) ($row['bot_id'] ?? ''),
            'status' => (string) ($row['status'] ?? 'unverified'),
            'observedUsername' => (string) ($row['observed_username'] ?? ''),
            'note' => telegramRedact((string) ($row['last_error'] ?? '')),
            'verifiedAt' => $row['verified_at'] ?? null,
        ];
    }
    foreach ($botRows as $alias => $row) {
        if (!isset($registry['bots'][$alias])) {
            $bots[] = ['alias' => $alias, 'registryStatus' => 'unregistered', 'tokenPresent' => false, 'expectedUsername' => '',
                'verifiedUsername' => (string) $row['username'], 'botId' => (string) $row['bot_id'], 'status' => 'unregistered',
                'observedUsername' => '', 'note' => 'history kept; no token stored', 'verifiedAt' => $row['verified_at']];
        }
    }

    $health = [];
    $h = $pdo->query(
        "SELECT dest_alias, status, COUNT(*) c FROM telegram_deliveries
          WHERE created_at >= (NOW() - INTERVAL 30 DAY) GROUP BY dest_alias, status"
    );
    foreach ($h->fetchAll(PDO::FETCH_ASSOC) as $r) {
        $health[$r['dest_alias']][$r['status']] = (int) $r['c'];
    }

    $destinations = [];
    $overlaps = [];
    $enabledByChat = [];
    foreach (telegramDestinationRows($pdo, $registry) as $alias => $entry) {
        $dest = $entry['registry'];
        $row = $entry['row'];
        $destinations[] = [
            'alias' => $alias,
            'registryStatus' => $dest['status'],
            'botAlias' => $dest['botAlias'],
            'chat' => $dest['chatId'] !== '' ? tgMaskChat($dest['chatId']) : '',
            'threadId' => $dest['threadId'],
            'revision' => $dest['revision'],
            'chatType' => (string) ($row['chat_type'] ?? ''),
            'chatVerified' => $row !== null && $row['chat_verified_at'] !== null,
            'enabled' => $row !== null && (bool) $row['enabled'],
            'subLead' => $row !== null && (bool) $row['sub_lead'],
            'subOrder' => $row !== null && (bool) $row['sub_order'],
            'allowOverlap' => $row !== null && (bool) $row['allow_overlap'],
            'label' => (string) ($row['label'] ?? ''),
            'health' => $health[$alias] ?? new stdClass(),
        ];
        if ($row !== null && (int) $row['enabled']) {
            $enabledByChat[$row['chat_id'] . '|' . $row['thread_id']][$row['bot_id']][] = $alias;
        }
    }
    foreach ($enabledByChat as $byBot) {
        if (count($byBot) > 1) {
            $overlaps[] = array_merge(...array_values($byBot));
        }
    }

    $heartbeat = null;
    try {
        $hb = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'telegram_worker_heartbeat'");
        $hb->execute();
        $heartbeat = json_decode((string) $hb->fetchColumn(), true) ?: null;
    } catch (PDOException $e) {
        /* none yet */
    }

    jsonResponse(['success' => true, 'data' => [
        'telegramEnabled' => $registry['enabled'],
        'bots' => $bots,
        'destinations' => $destinations,
        'overlaps' => $overlaps,
        'diagnostics' => $registry['diagnostics'],
        'settings' => leadSettings($pdo),
        'worker' => $heartbeat,
        'canEdit' => $isAdmin,
    ]]);
}

if ($method !== 'POST') {
    jsonResponse(['success' => false, 'error' => 'Method not allowed'], 405);
}
if (!$isAdmin) {
    jsonResponse(['success' => false, 'error' => 'শুধু অ্যাডমিন এই পরিবর্তন করতে পারেন।'], 403);
}

if ($action === 'verify_bots' || $action === 'verify_destinations') {
    rateLimit('telegram_verify', 10, 300);
    $results = $action === 'verify_bots' ? telegramVerifyBots($pdo) : telegramVerifyDestinations($pdo);
    guardAudit($pdo, $adminId, 'telegram_' . $action, 'telegram', implode(',', array_map(
        static fn ($k, $r) => $k . '=' . ($r['status'] ?? '?'), array_keys($results), $results)));
    jsonResponse(['success' => true, 'data' => $results]);
}

if ($action === 'accept_identity') {
    $alias = (string) ($data['alias'] ?? '');
    $ok = preg_match(TELEGRAM_ALIAS_PATTERN, $alias) && telegramAcceptIdentity($pdo, $alias);
    if ($ok) {
        guardAudit($pdo, $adminId, 'telegram_accept_identity', $alias, 'destinations disabled for re-activation');
    }
    jsonResponse(['success' => (bool) $ok, 'error' => $ok ? '' : 'এই বটের কোনো পরিচয় পরিবর্তন অপেক্ষমাণ নেই।'], $ok ? 200 : 409);
}

if ($action === 'save_destination') {
    $alias = (string) ($data['alias'] ?? '');
    if (!preg_match(TELEGRAM_ALIAS_PATTERN, $alias)) {
        jsonResponse(['success' => false, 'error' => 'অবৈধ গন্তব্য।'], 400);
    }
    $result = telegramSaveDestination($pdo, $alias, $data);
    if ($result['ok']) {
        guardAudit($pdo, $adminId, 'telegram_destination', $alias, sprintf('enabled=%d lead=%d order=%d overlap=%d',
            !empty($data['enabled']), !empty($data['subLead']), !empty($data['subOrder']), !empty($data['allowOverlap'])));
    }
    jsonResponse(['success' => $result['ok'], 'error' => $result['error'], 'overlapWith' => $result['overlapWith'] ?? null], $result['ok'] ? 200 : 409);
}

if ($action === 'save_settings') {
    $settings = [
        'idleMinutes' => max(5, min(1440, (int) ($data['idleMinutes'] ?? LEAD_IDLE_DEFAULT))),
        'retentionDays' => max(1, min(365, (int) ($data['retentionDays'] ?? LEAD_RETENTION_DEFAULT))),
        'captureEnabled' => !empty($data['captureEnabled']),
    ];
    $pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES ('checkout_lead_settings', ?)
                   ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)")->execute([json_encode($settings)]);
    guardAudit($pdo, $adminId, 'checkout_lead_settings', 'settings', json_encode($settings));
    jsonResponse(['success' => true, 'data' => leadSettings($pdo)]);
}

if ($action === 'test') {
    $alias = (string) ($data['alias'] ?? '');
    $nonce = strtolower((string) ($data['nonce'] ?? ''));
    if (!preg_match(TELEGRAM_ALIAS_PATTERN, $alias) || !preg_match('/^[a-f0-9]{16,40}$/', $nonce)) {
        jsonResponse(['success' => false, 'error' => 'অবৈধ অনুরোধ।'], 400);
    }
    rateLimit('telegram_test', 10, 300);
    // The nonce makes a double-click the SAME event: the second click finds it
    // and reports its status instead of sending again.
    $pdo->beginTransaction();
    $event = telegramEnqueue($pdo, 'test:' . $alias . ':' . $nonce, 'test', null, null, $alias);
    $pdo->commit();
    $stmt = $pdo->prepare('SELECT id, status, result FROM telegram_deliveries WHERE event_id = ? LIMIT 1');
    $stmt->execute([$event['eventId']]);
    $delivery = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$delivery) {
        jsonResponse(['success' => false, 'error' => 'আগে বট ও এই গন্তব্যের চ্যাট যাচাই করুন।'], 409);
    }
    $status = $delivery['status'];
    if ($event['created']) {
        $leaseOwner = 'admin-test-' . $adminId;
        $claim = $pdo->prepare("UPDATE telegram_deliveries SET status = 'processing', lease_owner = ?, leased_until = ? WHERE id = ? AND status = 'queued'");
        $claim->execute([$leaseOwner, leadAt(dbNow($pdo), 60), (int) $delivery['id']]);
        if ($claim->rowCount() === 1) {
            $status = telegramDispatchOne($pdo, (int) $delivery['id'], $leaseOwner);
        }
        guardAudit($pdo, $adminId, 'telegram_test', $alias, 'result=' . $status);
    }
    $stmt->execute([$event['eventId']]);
    $final = $stmt->fetch(PDO::FETCH_ASSOC);
    jsonResponse(['success' => $final['status'] === 'sent', 'data' => ['status' => $final['status'], 'result' => (string) $final['result'], 'repeated' => !$event['created']]]);
}

if ($action === 'retry_delivery' || $action === 'dismiss_delivery') {
    $id = (int) ($data['id'] ?? 0);
    $stmt = $pdo->prepare('SELECT status FROM telegram_deliveries WHERE id = ?');
    $stmt->execute([$id]);
    $current = (string) $stmt->fetchColumn();
    if (!in_array($current, ['failed', 'unknown', 'held'], true)) {
        jsonResponse(['success' => false, 'error' => 'শুধু ব্যর্থ, অনিশ্চিত বা আটকে থাকা বার্তায় এটি করা যায়।'], 409);
    }
    if ($action === 'retry_delivery' && $current === 'unknown' && empty($data['confirmDuplicateRisk'])) {
        jsonResponse(['success' => false, 'error' => 'এই বার্তাটি হয়তো পৌঁছে গেছে। আবার পাঠালে একই বার্তা দুবার যেতে পারে — নিশ্চিত হলে আবার চেষ্টা করুন।', 'needsConfirm' => true], 409);
    }
    if ($action === 'retry_delivery') {
        $pdo->prepare("UPDATE telegram_deliveries SET status = 'queued', next_attempt_at = NULL, result = 'manual_retry', attempts = 0 WHERE id = ?")->execute([$id]);
    } else {
        $pdo->prepare("UPDATE telegram_deliveries SET status = 'cancelled', result = 'dismissed' WHERE id = ?")->execute([$id]);
    }
    guardAudit($pdo, $adminId, 'telegram_' . $action, (string) $id, 'from=' . $current);
    jsonResponse(['success' => true]);
}

if ($action === 'env_template') {
    $text = telegramEnvTemplate((string) ($data['kind'] ?? ''), (string) ($data['alias'] ?? ''), (string) ($data['botAlias'] ?? ''));
    if ($text === null) {
        jsonResponse(['success' => false, 'error' => 'নাম শুধু বড় হাতের ইংরেজি অক্ষর ও সংখ্যা (A-Z, 0-9), অক্ষর দিয়ে শুরু।'], 400);
    }
    jsonResponse(['success' => true, 'data' => ['text' => $text]]);
}

jsonResponse(['success' => false, 'error' => 'Unknown action'], 400);
