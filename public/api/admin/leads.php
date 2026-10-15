<?php
/**
 * Admin Leads: opt-in checkout drafts for staff follow-up.
 *
 * List with search, server pagination, Asia/Dhaka date ranges, draft state and
 * follow-up filters, catalogue-resolved products, last activity, Telegram
 * delivery status and the linked order. Staff can add a note, mark Contacted /
 * Not interested, discard, and (admin) delete. Nothing here confirms an order,
 * marks a payment, or contacts a customer.
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/auth.php';
require_once __DIR__ . '/../utils/order_guard.php';
require_once __DIR__ . '/../utils/order_workflow.php';
require_once __DIR__ . '/../utils/telegram_schema.php';
require_once __DIR__ . '/../utils/checkout_leads.php';

$pdo = getDB();
telegramSchemaEnsure($pdo);

$authUser = requireAdminUser(['admin', 'moderator', 'viewer']);
$adminId = (int) ($authUser['id'] ?? 0);
$role = (string) ($authUser['role'] ?? 'viewer');
$canEdit = in_array($role, ['admin', 'moderator'], true);
$canDelete = $role === 'admin';

$method = $_SERVER['REQUEST_METHOD'];
$data = $method === 'POST' ? getInput() : [];
$action = strtolower(trim((string) ($data['action'] ?? $_GET['action'] ?? 'list')));

const LEAD_STATES_ALL = ['active', 'lead_eligible', 'checkout_submitted', 'awaiting_confirmation', 'awaiting_payment', 'converted', 'discarded', 'expired'];

if ($method === 'GET') {
    $page = max(1, (int) ($_GET['page'] ?? 1));
    $perPage = (int) ($_GET['perPage'] ?? 25);
    if (!in_array($perPage, [25, 50, 100], true)) {
        $perPage = 25;
    }
    $q = trim((string) ($_GET['q'] ?? ''));
    $state = (string) ($_GET['state'] ?? '');
    $followUp = (string) ($_GET['followUp'] ?? '');
    $preset = (string) ($_GET['range'] ?? '');
    $basis = ($_GET['basis'] ?? '') === 'created' ? 'created_at' : 'COALESCE(last_activity_at, created_at)';

    $where = [];
    $params = [];
    if ($q !== '') {
        $where[] = '(lead_ref LIKE ? OR customer_name LIKE ? OR phone LIKE ? OR order_id LIKE ?)';
        $like = '%' . mb_substr($q, 0, 60) . '%';
        array_push($params, $like, $like, $like, $like);
    }
    if ($followUp !== '' && in_array($followUp, LEAD_FOLLOW_UPS, true)) {
        $where[] = 'follow_up = ?';
        $params[] = $followUp;
    }
    if ($preset !== '') {
        $range = orderDateRange($pdo, $preset, (string) ($_GET['from'] ?? ''), (string) ($_GET['to'] ?? ''));
        if (!empty($range['start'])) {
            $where[] = "$basis >= ?";
            $params[] = $range['start'];
        }
        if (!empty($range['end'])) {
            $where[] = "$basis < ?";
            $params[] = $range['end'];
        }
    }
    // Tab counts ignore only the state filter, like the Orders page.
    $baseSql = $where ? ' WHERE ' . implode(' AND ', $where) : '';
    $countStmt = $pdo->prepare("SELECT state, COUNT(*) c FROM checkout_attempts$baseSql GROUP BY state");
    $countStmt->execute($params);
    $stateCounts = array_fill_keys(LEAD_STATES_ALL, 0);
    foreach ($countStmt->fetchAll(PDO::FETCH_ASSOC) as $r) {
        $stateCounts[$r['state']] = (int) $r['c'];
    }

    if ($state !== '' && in_array($state, LEAD_STATES_ALL, true)) {
        $where[] = 'state = ?';
        $params[] = $state;
    }
    $sqlWhere = $where ? ' WHERE ' . implode(' AND ', $where) : '';
    $total = $pdo->prepare("SELECT COUNT(*) FROM checkout_attempts$sqlWhere");
    $total->execute($params);
    $totalRows = (int) $total->fetchColumn();

    $offset = ($page - 1) * $perPage;
    $stmt = $pdo->prepare("SELECT * FROM checkout_attempts$sqlWhere ORDER BY $basis DESC, id DESC LIMIT $perPage OFFSET $offset");
    $stmt->execute($params);
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $ids = array_map(static fn ($r) => (int) $r['id'], $rows);
    $notify = [];
    $orders = [];
    if ($ids) {
        $in = implode(',', array_fill(0, count($ids), '?'));
        $n = $pdo->prepare(
            "SELECT e.attempt_id, d.status, d.edit_status, COUNT(*) c
               FROM telegram_deliveries d JOIN telegram_events e ON e.id = d.event_id
              WHERE e.event_type = 'lead' AND e.attempt_id IN ($in)
              GROUP BY e.attempt_id, d.status, d.edit_status"
        );
        $n->execute($ids);
        foreach ($n->fetchAll(PDO::FETCH_ASSOC) as $r) {
            $agg = &$notify[(int) $r['attempt_id']];
            $agg = $agg ?? ['total' => 0, 'sent' => 0, 'pending' => 0, 'failed' => 0, 'unknown' => 0, 'cancelled' => 0, 'edited' => 0];
            $agg['total'] += (int) $r['c'];
            $bucket = in_array($r['status'], ['queued', 'retry', 'processing', 'held'], true) ? 'pending' : $r['status'];
            if (isset($agg[$bucket])) {
                $agg[$bucket] += (int) $r['c'];
            }
            if ($r['edit_status'] === 'edited') {
                $agg['edited'] += (int) $r['c'];
            }
            unset($agg);
        }
        $orderIds = array_values(array_filter(array_unique(array_merge(array_column($rows, 'order_id'), array_column($rows, 'possible_order_id')))));
        if ($orderIds) {
            $o = $pdo->prepare('SELECT order_id, status, payment_status FROM orders WHERE order_id IN (' . implode(',', array_fill(0, count($orderIds), '?')) . ')');
            $o->execute($orderIds);
            foreach ($o->fetchAll(PDO::FETCH_ASSOC) as $r) {
                $orders[$r['order_id']] = ['status' => $r['status'], 'payment' => $r['payment_status'] ?? ''];
            }
        }
    }

    $offsetDb = dbClockOffset($pdo);
    $out = array_map(static function (array $r) use ($pdo, $notify, $orders, $offsetDb): array {
        $catalogue = leadCatalogueItems($pdo, json_decode((string) ($r['items_json'] ?? '[]'), true) ?: []);
        return [
            'leadRef' => $r['lead_ref'],
            'name' => html_entity_decode((string) ($r['customer_name'] ?? ''), ENT_QUOTES | ENT_HTML5, 'UTF-8'),
            'phone' => (string) ($r['phone'] ?? ''),
            'state' => $r['state'],
            'followUp' => $r['follow_up'],
            'source' => $r['source'],
            'items' => $catalogue['lines'],
            'estSubtotal' => $catalogue['subtotal'],
            'lastActivity' => orderDbToDhaka($r['last_activity_at'], $offsetDb),
            'createdAt' => orderDbToDhaka($r['created_at'], $offsetDb),
            'orderId' => $r['order_id'],
            'orderStatus' => $r['order_id'] ? ($orders[$r['order_id']] ?? null) : null,
            'possibleOrderId' => $r['possible_order_id'],
            'note' => (string) ($r['staff_note'] ?? ''),
            'closedReason' => (string) ($r['closed_reason'] ?? ''),
            'notification' => $notify[(int) $r['id']] ?? null,
            // New drafts: automatic capture. Drafts saved under the removed opt-in
            // checkbox keep their historical consent record, shown as recorded.
            'capture' => ['mode' => $r['capture_mode'] ?? ($r['consent_version'] ? 'opt_in' : null), 'at' => orderDbToDhaka($r['captured_at'] ?? $r['consent_at'], $offsetDb)],
            'consent' => ['version' => $r['consent_version'], 'at' => orderDbToDhaka($r['consent_at'], $offsetDb)],
        ];
    }, $rows);

    jsonResponse(['success' => true, 'data' => [
        'rows' => $out,
        'total' => $totalRows,
        'page' => $page,
        'perPage' => $perPage,
        'stateCounts' => $stateCounts,
        'permissions' => ['edit' => $canEdit, 'delete' => $canDelete],
        'settings' => leadSettings($pdo),
    ]]);
}

if ($method !== 'POST') {
    jsonResponse(['success' => false, 'error' => 'Method not allowed'], 405);
}

$leadRef = strtoupper(substr(trim((string) ($data['leadRef'] ?? '')), 0, 12));
$stmt = $pdo->prepare('SELECT * FROM checkout_attempts WHERE lead_ref = ? LIMIT 1');
$stmt->execute([$leadRef]);
$attempt = $stmt->fetch(PDO::FETCH_ASSOC);
if (!$attempt) {
    jsonResponse(['success' => false, 'error' => 'Lead not found.'], 404);
}

if ($action === 'follow_up') {
    if (!$canEdit) {
        jsonResponse(['success' => false, 'error' => 'Not allowed.'], 403);
    }
    $value = (string) ($data['followUp'] ?? '');
    if (!in_array($value, LEAD_FOLLOW_UPS, true)) {
        jsonResponse(['success' => false, 'error' => 'Invalid follow-up status.'], 400);
    }
    // Follow-up is staff bookkeeping only: it never changes an order or payment.
    $pdo->prepare('UPDATE checkout_attempts SET follow_up = ? WHERE id = ?')->execute([$value, (int) $attempt['id']]);
    guardAudit($pdo, $adminId, 'lead_follow_up', $leadRef, $value);
    jsonResponse(['success' => true]);
}

if ($action === 'note') {
    if (!$canEdit) {
        jsonResponse(['success' => false, 'error' => 'Not allowed.'], 403);
    }
    $note = mb_substr(trim(strip_tags((string) ($data['note'] ?? ''))), 0, 1000);
    $pdo->prepare('UPDATE checkout_attempts SET staff_note = ? WHERE id = ?')->execute([$note !== '' ? $note : null, (int) $attempt['id']]);
    guardAudit($pdo, $adminId, 'lead_note', $leadRef, 'updated');   // never the note body
    jsonResponse(['success' => true]);
}

if ($action === 'discard') {
    if (!$canEdit) {
        jsonResponse(['success' => false, 'error' => 'Not allowed.'], 403);
    }
    if (!in_array($attempt['state'], LEAD_OPEN_STATES, true)) {
        jsonResponse(['success' => false, 'error' => 'Only active or lead-eligible drafts can be dismissed.'], 409);
    }
    leadCloseAttempt($pdo, $attempt, LEAD_DISCARDED, 'staff_discarded', false, dbNow($pdo));
    guardAudit($pdo, $adminId, 'lead_discard', $leadRef, '');
    jsonResponse(['success' => true]);
}

if ($action === 'delete') {
    if (!$canDelete) {
        jsonResponse(['success' => false, 'error' => 'Only an admin can delete leads.'], 403);
    }
    leadCancelUnsent($pdo, (int) $attempt['id'], 'deleted');
    $telegram = ['deleted' => 0, 'notDeleted' => 0];
    if (!empty($data['deleteTelegram'])) {
        // Best effort, through each message's original bot. Telegram may refuse
        // (e.g. old messages); the local record is deleted either way.
        $sent = $pdo->prepare(
            "SELECT d.bot_id, d.chat_id, d.provider_message_id FROM telegram_deliveries d JOIN telegram_events e ON e.id = d.event_id
              WHERE e.attempt_id = ? AND e.event_type = 'lead' AND d.status = 'sent' AND d.provider_message_id IS NOT NULL"
        );
        $sent->execute([(int) $attempt['id']]);
        $registry = telegramRegistry();
        $bots = telegramBotRows($pdo);
        foreach ($sent->fetchAll(PDO::FETCH_ASSOC) as $d) {
            $alias = null;
            foreach ($bots as $row) {
                if ($row['status'] === 'verified' && (string) $row['bot_id'] === (string) $d['bot_id'] && ($registry['bots'][$row['alias']]['status'] ?? '') === 'ok') {
                    $alias = $row['alias'];
                    break;
                }
            }
            $res = $alias ? telegramCall($alias, 'deleteMessage', ['chat_id' => (string) $d['chat_id'], 'message_id' => (int) $d['provider_message_id']], 8) : ['ok' => false];
            $res['ok'] ? $telegram['deleted']++ : $telegram['notDeleted']++;
        }
    }
    $pdo->prepare('UPDATE telegram_events SET attempt_id = NULL WHERE attempt_id = ?')->execute([(int) $attempt['id']]);
    $pdo->prepare('DELETE FROM checkout_attempts WHERE id = ?')->execute([(int) $attempt['id']]);
    guardAudit($pdo, $adminId, 'lead_delete', $leadRef, sprintf('telegram deleted=%d kept=%d', $telegram['deleted'], $telegram['notDeleted']));
    jsonResponse(['success' => true, 'data' => $telegram]);
}

jsonResponse(['success' => false, 'error' => 'Unknown action'], 400);
