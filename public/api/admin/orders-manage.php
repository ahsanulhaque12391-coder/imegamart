<?php
/**
 * §15 systematic order management.
 *
 * Server-side search, filtering, sorting, pagination and full-result totals;
 * Asia/Dhaka date semantics with a visible date basis; fulfilment, payment and
 * COD settlement kept as three independent dimensions; an order timeline; safe
 * bulk actions with per-order results; and optimistic concurrency so two staff
 * cannot silently overwrite each other.
 *
 * Additive: it reads and writes the existing `orders` table and leaves
 * orders.php untouched for checkout.
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/auth.php';
require_once __DIR__ . '/../utils/order_workflow.php';
require_once __DIR__ . '/../utils/paypulse.php';
require_once __DIR__ . '/../utils/order_guard.php';
require_once __DIR__ . '/../utils/purchase_events.php';

header('X-Robots-Tag: noindex, nofollow');
header('Cache-Control: no-store, no-cache, must-revalidate, private');

$pdo = getDB();
orderWorkflowSchema($pdo);

$authUser = requireAdminUser(['admin', 'moderator', 'viewer']);
$adminId = (int) $authUser['id'];
$role = (string) ($authUser['role'] ?? 'viewer');

/** Staff permissions. A viewer may look; only an admin may refund or export. */
function orderCan(string $role, string $capability): bool
{
    static $matrix = [
        'admin'     => ['view', 'confirm', 'edit', 'dispatch', 'refund', 'export', 'settle', 'bulk', 'delete'],
        'moderator' => ['view', 'confirm', 'edit', 'dispatch', 'bulk'],
        'viewer'    => ['view'],
    ];
    return in_array($capability, $matrix[$role] ?? [], true);
}

function orderRequire(string $role, string $capability): void
{
    if (!orderCan($role, $capability)) {
        logAndError('You do not have permission to do this.', 403);
    }
}

$method = $_SERVER['REQUEST_METHOD'];
$data = $method === 'POST' ? getInput() : [];
$action = strtolower(trim((string) ($data['action'] ?? $_GET['action'] ?? '')));

// ─────────────────────────────── GET: list ──────────────────────────────────
if ($method === 'GET' && ($action === '' || $action === 'list')) {
    $page = max(1, (int) ($_GET['page'] ?? 1));
    $perPage = min(100, max(1, (int) ($_GET["perPage"] ?? 25)));
    $offset = ($page - 1) * $perPage;

    $filter = orderListFilter($pdo, $_GET);
    $basis = $filter['basis'];
    $dateColumn = $filter['dateColumn'];
    $range = $filter['range'];
    $whereSql = $filter['where'];
    $params = $filter['params'];
    $orderSql = orderListOrderBy($_GET);

    // Totals across the WHOLE filtered result, not just this page.
    $summaryStmt = $pdo->prepare(
        "SELECT COUNT(*) AS order_count,
                COALESCE(SUM(total), 0)     AS placed_value,
                COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total ELSE 0 END), 0) AS paid_value,
                COALESCE(SUM(CASE WHEN payment_status IN ('refunded','partially_refunded') THEN total ELSE 0 END), 0) AS refunded_value,
                COALESCE(SUM(CASE WHEN payment = 'cod' AND payment_status <> 'paid'
                                   AND status NOT IN ('cancelled','returned') THEN total ELSE 0 END), 0) AS pending_cod,
                COALESCE(SUM(CASE WHEN settlement_status = 'settled_to_merchant' THEN total ELSE 0 END), 0) AS settled_value
           FROM orders WHERE $whereSql"
    );
    $summaryStmt->execute($params);
    $summary = $summaryStmt->fetch() ?: [];

    /**
     * Profit over the same filtered set.
     *
     * Gross profit = what the customer paid for the GOODS, minus what those
     * goods cost. Delivery is left out of both sides: the customer's delivery
     * charge is money passed on to a courier whose bill this shop does not
     * record, so folding it in would invent a margin. The discount is taken
     * off revenue, because it is money genuinely not received.
     *
     * Cancelled and returned orders are excluded — no goods were sold.
     *
     * A line's cost is the snapshot frozen at order time (orders.php); a line
     * placed before the product had a cost price falls back to the product's
     * CURRENT cost price, so adding cost prices under Products really does
     * bring old orders into the figure. An order with ANY line that has
     * neither is counted in orders_missing_cost instead of being quietly
     * treated as free stock. A profit figure that silently assumes zero cost
     * is worse than no figure.
     */
    $profit = ['revenue' => 0.0, 'cost' => 0.0, 'gross' => 0.0, 'orders_costed' => 0, 'orders_missing_cost' => 0];
    try {
        $profitStmt = $pdo->prepare(
            "SELECT
                COALESCE(SUM(CASE WHEN t.missing = 0 THEN t.goods - t.discount ELSE 0 END), 0) AS revenue,
                COALESCE(SUM(CASE WHEN t.missing = 0 THEN t.cost ELSE 0 END), 0)               AS cost,
                COALESCE(SUM(CASE WHEN t.missing = 0 THEN 1 ELSE 0 END), 0)                    AS orders_costed,
                COALESCE(SUM(CASE WHEN t.missing > 0 THEN 1 ELSE 0 END), 0)                    AS orders_missing_cost
             FROM (
                SELECT o.id,
                       MIN(o.discount)                                       AS discount,
                       COALESCE(SUM(oi.price * oi.quantity), 0)              AS goods,
                       COALESCE(SUM(COALESCE(oi.cost_price, (SELECT p.cost_price FROM products p WHERE p.id = oi.product_id)) * oi.quantity), 0) AS cost,
                       SUM(CASE WHEN COALESCE(oi.cost_price, (SELECT p.cost_price FROM products p WHERE p.id = oi.product_id)) IS NULL THEN 1 ELSE 0 END) AS missing
                  FROM orders o
                  JOIN order_items oi ON oi.order_id = o.id
                 WHERE $whereSql AND o.status NOT IN ('cancelled','returned')
                 GROUP BY o.id
             ) t"
        );
        $profitStmt->execute($params);
        $pRow = $profitStmt->fetch() ?: [];
        $profit['revenue'] = round((float) ($pRow['revenue'] ?? 0), 2);
        $profit['cost'] = round((float) ($pRow['cost'] ?? 0), 2);
        $profit['gross'] = round($profit['revenue'] - $profit['cost'], 2);
        $profit['orders_costed'] = (int) ($pRow['orders_costed'] ?? 0);
        $profit['orders_missing_cost'] = (int) ($pRow['orders_missing_cost'] ?? 0);
    } catch (Throwable $e) {
        // An install that has not migrated yet has no cost_price column. The
        // orders page must still work; profit simply reports nothing.
        serverLog('Profit summary unavailable: ' . $e->getMessage(), 'INFO');
        $profit['unavailable'] = true;
    }

    // Status tabs: counts over the full result of every OTHER filter (date,
    // search, payment, courier…) — deliberately ignoring the status filter, so
    // each tab shows how many orders it would list. The count and money totals
    // above DO include the status filter: they describe the rows being listed.
    $withoutStatus = $_GET;
    unset($withoutStatus['status']);
    $tabFilter = orderListFilter($pdo, $withoutStatus);
    $tabStmt = $pdo->prepare("SELECT status, COUNT(*) AS n FROM orders WHERE {$tabFilter['where']} GROUP BY status");
    $tabStmt->execute($tabFilter['params']);
    $statusCounts = [];
    $allStatuses = 0;
    foreach ($tabStmt->fetchAll() as $tabRow) {
        $statusCounts[(string) $tabRow['status']] = (int) $tabRow['n'];
        $allStatuses += (int) $tabRow['n'];
    }
    $statusCounts['all'] = $allStatuses;

    $listStmt = $pdo->prepare(
        "SELECT id, order_id, customer_name, customer_phone, customer_email, district,
                subtotal, delivery, discount, total, payment, payment_status, settlement_status,
                status, courier_name, tracking_number, assigned_to, row_version,
                created_at, confirmed_at, paid_at, dispatched_at, delivered_at, settled_at
           FROM orders WHERE $whereSql $orderSql LIMIT $perPage OFFSET $offset"
    );
    $listStmt->execute($params);

    $dbOffset = dbClockOffset($pdo);
    $rows = array_map(static function (array $r) use ($dbOffset): array {
        return [
            // Every timestamp as Asia/Dhaka wall-clock time, for display.
            'dhaka' => [
                'placed'     => orderDbToDhaka($r['created_at'], $dbOffset),
                'confirmed'  => orderDbToDhaka($r['confirmed_at'], $dbOffset),
                'paid'       => orderDbToDhaka($r['paid_at'], $dbOffset),
                'dispatched' => orderDbToDhaka($r['dispatched_at'], $dbOffset),
                'delivered'  => orderDbToDhaka($r['delivered_at'], $dbOffset),
                'settled'    => orderDbToDhaka($r['settled_at'], $dbOffset),
            ],
            'id'            => (int) $r['id'],
            'orderId'       => (string) $r['order_id'],
            'customerName'  => (string) $r['customer_name'],
            'customerPhone' => (string) $r['customer_phone'],
            'customerEmail' => (string) ($r['customer_email'] ?? ''),
            'district'      => (string) $r['district'],
            'subtotal'      => (float) $r['subtotal'],
            'delivery'      => (float) $r['delivery'],
            'discount'      => (float) $r['discount'],
            'total'         => (float) $r['total'],
            'payment'       => (string) $r['payment'],
            'paymentStatus' => (string) $r['payment_status'],
            'settlement'    => (string) $r['settlement_status'],
            'fulfilment'    => fulfilmentState((string) $r['status']),
            'status'        => (string) $r['status'],
            'courier'       => (string) ($r['courier_name'] ?? ''),
            'tracking'      => (string) ($r['tracking_number'] ?? ''),
            'assignedTo'    => $r['assigned_to'] !== null ? (int) $r['assigned_to'] : null,
            'rowVersion'    => (int) $r['row_version'],
            'createdAt'     => (string) $r['created_at'],
            'confirmedAt'   => $r['confirmed_at'],
            'paidAt'        => $r['paid_at'],
            'dispatchedAt'  => $r['dispatched_at'],
            'deliveredAt'   => $r['delivered_at'],
            'settledAt'     => $r['settled_at'],
            'nextFulfilment' => FULFILMENT_TRANSITIONS[fulfilmentState((string) $r['status'])] ?? [],
        ];
    }, $listStmt->fetchAll());

    // What each order on this page contains, for the order cards — one query per page.
    if ($rows) {
        $dbIds = array_column($rows, 'id');
        $in = implode(',', array_fill(0, count($dbIds), '?'));
        $itemStmt = $pdo->prepare("SELECT order_id, product_name, variant, quantity FROM order_items WHERE order_id IN ($in) ORDER BY id");
        $itemStmt->execute($dbIds);
        $byOrder = [];
        foreach ($itemStmt->fetchAll() as $it) {
            $byOrder[(int) $it['order_id']][] = [
                'name' => (string) $it['product_name'],
                'variant' => (string) ($it['variant'] ?? ''),
                'quantity' => (int) $it['quantity'],
            ];
        }
        foreach ($rows as &$row) {
            $row['items'] = $byOrder[$row['id']] ?? [];
        }
        unset($row);
    }

    $count = (int) ($summary['order_count'] ?? 0);
    jsonResponse(['success' => true, 'data' => [
        'rows' => $rows,
        'statusCounts' => $statusCounts,
        'page' => $page,
        'perPage' => $perPage,
        'total' => $count,
        'totalPages' => (int) ceil($count / $perPage),
        'dateBasis' => $basis,
        'dateBasisColumn' => $dateColumn,
        'range' => ['label' => $range['label'], 'start' => $range['start'], 'end' => $range['end']],
        'timezone' => ORDER_TZ,
        'summary' => [
            // Named so nobody can mistake pending COD for realised revenue.
            'orderCount'      => $count,
            'placedValue'     => (float) ($summary['placed_value'] ?? 0),
            'paidValue'       => (float) ($summary['paid_value'] ?? 0),
            'refundedValue'   => (float) ($summary['refunded_value'] ?? 0),
            'pendingCod'      => (float) ($summary['pending_cod'] ?? 0),
            'settledToMerchant' => (float) ($summary['settled_value'] ?? 0),
            'definition' => 'placedValue = sum of order totals in range. pendingCod is NOT revenue. '
                . 'settledToMerchant counts only money actually settled, never dispatch or delivery.',
        ],
        'profit' => [
            'available'         => empty($profit['unavailable']),
            'goodsRevenue'      => $profit['revenue'],
            'goodsCost'         => $profit['cost'],
            'grossProfit'       => $profit['gross'],
            'ordersCosted'      => $profit['orders_costed'],
            'ordersMissingCost' => $profit['orders_missing_cost'],
            'definition' => 'grossProfit = (item prices - discount) - item costs, for orders that are '
                . 'neither cancelled nor returned. Delivery is excluded on BOTH sides: the shop does not '
                . 'record what the courier charges it. A line without a cost snapshot uses the current product cost price; orders with any item that has neither are '
                . 'left out entirely and counted in ordersMissingCost.',
        ],
        'permissions' => [
            'confirm' => orderCan($role, 'confirm'),
            'dispatch' => orderCan($role, 'dispatch'),
            'refund' => orderCan($role, 'refund'),
            'export' => orderCan($role, 'export'),
            'settle' => orderCan($role, 'settle'),
            'bulk' => orderCan($role, 'bulk'),
            'delete' => orderCan($role, 'delete'),
        ],
    ]]);
}

// ─────────────────────────────── GET: CSV export ────────────────────────────
// ─────────────────────────── GET: one order in full ─────────────────────────
if ($method === 'GET' && $action === 'detail') {
    $orderId = sanitize((string) ($_GET['orderId'] ?? ''), 50);
    if ($orderId === '') {
        logAndError('orderId is required', 400);
    }
    $stmt = $pdo->prepare('SELECT * FROM orders WHERE order_id = ? LIMIT 1');
    $stmt->execute([$orderId]);
    $o = $stmt->fetch();
    if (!$o) {
        logAndError('Order not found.', 404);
    }
    $itemStmt = $pdo->prepare('SELECT product_id, product_name, variant, quantity, price, total FROM order_items WHERE order_id = ? ORDER BY id');
    $itemStmt->execute([(int) $o['id']]);
    $fulfilment = fulfilmentState((string) $o['status']);
    jsonResponse(['success' => true, 'data' => [
        'orderId'       => (string) $o['order_id'],
        'customerName'  => (string) $o['customer_name'],
        'customerPhone' => (string) $o['customer_phone'],
        'customerEmail' => (string) ($o['customer_email'] ?? ''),
        'district'      => (string) $o['district'],
        // The thana/area the customer picked and the zone it resolved to. The
        // zone is what set the delivery charge, so seeing it next to the
        // address is how a wrong charge gets spotted.
        'deliveryArea'  => (string) ($o['delivery_area'] ?? ''),
        'deliveryZone'  => (string) ($o['delivery_zone'] ?? ''),
        'address'       => (string) ($o['address'] ?? ''),
        'notes'         => (string) ($o['notes'] ?? ''),
        'subtotal'      => (float) $o['subtotal'],
        'delivery'      => (float) $o['delivery'],
        'discount'      => (float) $o['discount'],
        'total'         => (float) $o['total'],
        'couponCode'    => (string) ($o['coupon_code'] ?? ''),
        'payment'       => (string) $o['payment'],
        'paymentPhone'  => (string) ($o['payment_phone'] ?? ''),
        'paymentTxnId'  => (string) ($o['payment_txn_id'] ?? ''),
        'paymentStatus' => (string) $o['payment_status'],
        // Whether this order is settled by hand or by PayPulse. It decides
        // which actions the admin is allowed to take on it, so it has to be
        // visible rather than inferred.
        'verificationMethod' => paypulseOrderMethod($o['payment_verification_method'] ?? null),
        'settlement'    => (string) $o['settlement_status'],
        'status'        => (string) $o['status'],
        'fulfilment'    => $fulfilment,
        'nextFulfilment' => FULFILMENT_TRANSITIONS[$fulfilment] ?? [],
        'courier'       => (string) ($o['courier_name'] ?? ''),
        'tracking'      => (string) ($o['tracking_number'] ?? ''),
        'rowVersion'    => (int) $o['row_version'],
        'createdAt'     => (string) $o['created_at'],
        'confirmedAt'   => $o['confirmed_at'],
        'paidAt'        => $o['paid_at'],
        'dispatchedAt'  => $o['dispatched_at'],
        'deliveredAt'   => $o['delivered_at'],
        'settledAt'     => $o['settled_at'],
        'items' => array_map(static function (array $i): array {
            return [
                'productId' => $i['product_id'] !== null ? (int) $i['product_id'] : null,
                'name' => html_entity_decode((string) $i['product_name'], ENT_QUOTES | ENT_HTML5, 'UTF-8'),
                'variant' => (string) ($i['variant'] ?? ''),
                'quantity' => (int) $i['quantity'],
                'price' => (float) $i['price'],
                'total' => (float) $i['total'],
            ];
        }, $itemStmt->fetchAll()),
        'permissions' => [
            'confirm' => orderCan($role, 'confirm'), 'dispatch' => orderCan($role, 'dispatch'),
            'edit' => orderCan($role, 'edit'), 'refund' => orderCan($role, 'refund'),
            'settle' => orderCan($role, 'settle'),
        ],
    ]]);
}

if ($method === 'GET' && $action === 'export') {
    orderRequire($role, 'export');
    require_once __DIR__ . '/../utils/order_export.php';

    $filter = orderListFilter($pdo, $_GET);
    $countStmt = $pdo->prepare("SELECT COUNT(*) FROM orders WHERE {$filter['where']}");
    $countStmt->execute($filter['params']);
    $count = (int) $countStmt->fetchColumn();
    if ($count > ORDER_EXPORT_MAX_ROWS) {
        logAndError(sprintf(
            'This filter has %d orders; at most %d can be exported at once. Narrow it by date or status.',
            $count,
            ORDER_EXPORT_MAX_ROWS
        ), 413);
    }

    // Record who exported how much, never what: the search term may be a phone number.
    guardAudit($pdo, $adminId, 'order_export', (string) $filter['range']['label'], sprintf(
        '%d rows; basis=%s; status=%s; search=%s',
        $count,
        $filter['basis'],
        orderQueryString($_GET, 'status', 'all'),
        trim(orderQueryString($_GET, 'search')) !== '' ? 'yes' : 'no'
    ));

    $stmt = orderExportStatement($pdo, $filter, orderListOrderBy($_GET));
    $dbOffset = dbClockOffset($pdo);
    $filename = 'orders-' . (new DateTimeImmutable('now', new DateTimeZone(ORDER_TZ)))->format('Ymd-His') . '.csv';

    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="' . $filename . '"');
    $out = fopen('php://output', 'wb');
    fwrite($out, "\xEF\xBB\xBF"); // BOM: Excel then reads the file as UTF-8, so Bangla survives
    fputcsv($out, ORDER_EXPORT_HEADERS, ',', '"', '');
    while (($r = $stmt->fetch()) !== false) {
        fputcsv($out, orderExportRow($r, $dbOffset), ',', '"', '');
    }
    fclose($out);
    exit;
}

// ─────────────────────────── GET: one order timeline ────────────────────────
if ($method === 'GET' && $action === 'timeline') {
    $orderId = sanitize((string) ($_GET['orderId'] ?? ''), 50);
    if ($orderId === '') {
        logAndError('orderId is required', 400);
    }
    $stmt = $pdo->prepare(
        "SELECT actor_id, actor_label, dimension, from_value, to_value, reason,
                internal_note, customer_visible, created_at
           FROM order_timeline WHERE order_id = ? ORDER BY created_at ASC, id ASC LIMIT 200"
    );
    $stmt->execute([$orderId]);
    $entries = array_map(static function (array $r) use ($role): array {
        return [
            'actorId' => $r['actor_id'] !== null ? (int) $r['actor_id'] : null,
            'actor' => (string) ($r['actor_label'] ?? ''),
            'dimension' => (string) $r['dimension'],
            'from' => $r['from_value'],
            'to' => $r['to_value'],
            'reason' => (string) ($r['reason'] ?? ''),
            // Internal notes stay separate from customer-visible updates, and
            // a viewer never sees them at all.
            'internalNote' => $role === 'viewer' ? null : ($r['internal_note'] ?? null),
            'customerVisible' => (bool) $r['customer_visible'],
            'at' => (string) $r['created_at'],
        ];
    }, $stmt->fetchAll());
    jsonResponse(['success' => true, 'data' => $entries]);
}

if ($method !== 'POST') {
    logAndError('Method not allowed', 405);
}

/**
 * Apply one dimension change to one order, with optimistic concurrency.
 * @return array{ok:bool, error:string}
 */
function orderApplyChange(PDO $pdo, int $adminId, string $actorLabel, string $role, array $req): array
{
    $orderId = sanitize((string) ($req['orderId'] ?? ''), 50);
    if ($orderId === '') {
        return ['ok' => false, 'error' => 'orderId is required'];
    }

    $stmt = $pdo->prepare("SELECT * FROM orders WHERE order_id = ? LIMIT 1 FOR UPDATE");
    $stmt->execute([$orderId]);
    $order = $stmt->fetch();
    if (!$order) {
        return ['ok' => false, 'error' => 'Order not found.'];
    }

    // Stale-edit detection: the client must send the row_version it read.
    $expected = isset($req['rowVersion']) ? (int) $req['rowVersion'] : null;
    if ($expected !== null && $expected !== (int) $order['row_version']) {
        return ['ok' => false, 'error' => 'Someone else changed this order already. Refresh and look again.'];
    }

    $dimension = (string) ($req['dimension'] ?? '');
    $to = (string) ($req['to'] ?? '');
    $reason = (string) ($req['reason'] ?? '');
    $note = (string) ($req['internalNote'] ?? '');

    if ($dimension === 'fulfilment') {
        $from = fulfilmentState((string) $order['status']);
        if (!fulfilmentCanTransition($from, $to)) {
            return ['ok' => false, 'error' => "Cannot move from '$from' to '$to'."];
        }
        if (in_array($to, ['dispatched'], true) && !orderCan($role, 'dispatch')) {
            return ['ok' => false, 'error' => 'You may not dispatch orders.'];
        }
        if (!orderCan($role, 'confirm')) {
            return ['ok' => false, 'error' => 'You may not change the status.'];
        }

        $sets = ['status = ?', 'row_version = row_version + 1'];
        $params = [fulfilmentStatusValue($to)];
        $tsColumn = fulfilmentTimestampColumn($to);
        if ($tsColumn !== null) {
            $sets[] = "`$tsColumn` = COALESCE(`$tsColumn`, NOW())";
        }
        $params[] = $orderId;
        $pdo->prepare('UPDATE orders SET ' . implode(', ', $sets) . ' WHERE order_id = ?')->execute($params);

        orderTimelineAdd($pdo, $orderId, $adminId, $actorLabel, 'fulfilment', $from, $to, $reason, $note,
            in_array($to, ['confirmed', 'dispatched', 'delivered'], true));
        return ['ok' => true, 'error' => ''];
    }

    if ($dimension === 'payment') {
        if (!in_array($to, PAYMENT_STATES, true)) {
            return ['ok' => false, 'error' => 'Invalid payment status.'];
        }
        if (in_array($to, ['refunded', 'partially_refunded'], true) && !orderCan($role, 'refund')) {
            return ['ok' => false, 'error' => 'You may not refund.'];
        }
        if (!orderCan($role, 'edit')) {
            return ['ok' => false, 'error' => 'You may not change the payment.'];
        }
        // An order whose payment is verified automatically must not also be
        // marked paid by hand: the webhook may be in flight, and two paths
        // confirming the same payment is exactly the double-finalization this
        // architecture exists to prevent. Orders created before this feature
        // have NULL here and stay manually approvable, as they always were.
        if (paypulseOrderMethod($order['payment_verification_method'] ?? null) === PAYMENT_VERIFY_PAYPULSE
            && in_array($to, ['paid', 'failed'], true)) {
            return ['ok' => false, 'error' => 'PayPulse verifies this order’s payment automatically. It cannot be changed by hand.'];
        }
        $from = (string) $order['payment_status'];
        $pdo->prepare(
            "UPDATE orders SET payment_status = ?, paid_at = CASE WHEN ? = 'paid' THEN COALESCE(paid_at, NOW()) ELSE paid_at END,
                               row_version = row_version + 1
              WHERE order_id = ?"
        )->execute([$to, $to, $orderId]);
        orderTimelineAdd($pdo, $orderId, $adminId, $actorLabel, 'payment', $from, $to, $reason, $note, false);
        return ['ok' => true, 'error' => ''];
    }

    if ($dimension === 'settlement') {
        if (!in_array($to, SETTLEMENT_STATES, true)) {
            return ['ok' => false, 'error' => 'Invalid settlement status.'];
        }
        if (!orderCan($role, 'settle')) {
            return ['ok' => false, 'error' => 'You may not mark settlements.'];
        }
        // Settlement is about money reaching the merchant. Dispatch or delivery
        // alone must never set it — only an explicit action here.
        $from = (string) $order['settlement_status'];
        $pdo->prepare(
            "UPDATE orders SET settlement_status = ?,
                               settled_at = CASE WHEN ? = 'settled_to_merchant' THEN COALESCE(settled_at, NOW()) ELSE settled_at END,
                               row_version = row_version + 1
              WHERE order_id = ?"
        )->execute([$to, $to, $orderId]);
        orderTimelineAdd($pdo, $orderId, $adminId, $actorLabel, 'settlement', $from, $to, $reason, $note, false);
        return ['ok' => true, 'error' => ''];
    }

    if ($dimension === 'note') {
        if (!orderCan($role, 'edit')) {
            return ['ok' => false, 'error' => 'You may not add notes.'];
        }
        orderTimelineAdd($pdo, $orderId, $adminId, $actorLabel, 'note', null, null, $reason, $note,
            !empty($req['customerVisible']));
        return ['ok' => true, 'error' => ''];
    }

    return ['ok' => false, 'error' => 'Unknown change.'];
}

if ($action === 'update') {
    $actorLabel = (string) ($authUser['email'] ?? 'admin');
    $pdo->beginTransaction();
    try {
        $result = orderApplyChange($pdo, $adminId, $actorLabel, $role, $data);
        if (!$result['ok']) {
            $pdo->rollBack();
            jsonResponse(['success' => false, 'error' => $result['error']], 409);
        }
        $pdo->commit();
        // After commit: a Telegram problem can never undo the confirmation.
        if (($data['dimension'] ?? '') === 'fulfilment' && ($data['to'] ?? '') === 'confirmed') {
            require_once __DIR__ . '/../utils/checkout_leads.php';
            telegramOrderConfirmed($pdo, sanitize((string) ($data['orderId'] ?? ''), 50));
        }
        // A wallet payment marked paid on an already-confirmed order completes its Purchase.
        if (($data['dimension'] ?? '') === 'payment' && ($data['to'] ?? '') === 'paid') {
            require_once __DIR__ . '/../utils/server_tracking.php';
            purchaseOnOrderConfirmed($pdo, sanitize((string) ($data['orderId'] ?? ''), 50));
        }
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        serverLog('Order update failed: ' . $e->getMessage(), 'ERROR');
        jsonResponse(['success' => false, 'error' => 'Could not save the change.'], 500);
    }
    guardAudit($pdo, $adminId, 'order_update', (string) ($data['orderId'] ?? ''),
        (string) ($data['dimension'] ?? '') . '->' . (string) ($data['to'] ?? ''));
    jsonResponse(['success' => true]);
}

/**
 * Bulk action. Each order is applied in its OWN transaction and reported
 * individually — one invalid transition must not silently abort the rest, and
 * the caller gets a per-order result rather than a single opaque success.
 */
if ($action === 'bulk') {
    orderRequire($role, 'bulk');
    $orderIds = is_array($data['orderIds'] ?? null) ? $data['orderIds'] : [];
    if ($orderIds === [] || count($orderIds) > 200) {
        logAndError('Select 1 to 200 orders.', 400);
    }
    $actorLabel = (string) ($authUser['email'] ?? 'admin');

    $results = [];
    $succeeded = 0;
    foreach ($orderIds as $rawId) {
        $orderId = sanitize((string) $rawId, 50);
        $pdo->beginTransaction();
        try {
            // rowVersion is deliberately not enforced for bulk: the operator is
            // acting on a selection, and each order is still validated against
            // its own current state below.
            $res = orderApplyChange($pdo, $adminId, $actorLabel, $role, [
                'orderId' => $orderId,
                'dimension' => (string) ($data['dimension'] ?? ''),
                'to' => (string) ($data['to'] ?? ''),
                'reason' => (string) ($data['reason'] ?? 'bulk action'),
            ]);
            if ($res['ok']) {
                $pdo->commit();
                $succeeded++;
                if (($data['dimension'] ?? '') === 'fulfilment' && ($data['to'] ?? '') === 'confirmed') {
                    require_once __DIR__ . '/../utils/checkout_leads.php';
                    telegramOrderConfirmed($pdo, $orderId);
                }
                if (($data['dimension'] ?? '') === 'payment' && ($data['to'] ?? '') === 'paid') {
                    require_once __DIR__ . '/../utils/server_tracking.php';
                    purchaseOnOrderConfirmed($pdo, $orderId);
                }
            } else {
                $pdo->rollBack();
            }
            $results[] = ['orderId' => $orderId, 'ok' => $res['ok'], 'error' => $res['error']];
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            $results[] = ['orderId' => $orderId, 'ok' => false, 'error' => 'An error occurred'];
        }
    }

    guardAudit($pdo, $adminId, 'order_bulk', (string) ($data['dimension'] ?? ''),
        $succeeded . '/' . count($orderIds) . ' applied');
    jsonResponse(['success' => true, 'data' => [
        'selected' => count($orderIds),
        'succeeded' => $succeeded,
        'failed' => count($orderIds) - $succeeded,
        'results' => $results,
    ]]);
}

/**
 * One-click cleanup of cancelled orders. Only rows whose status is
 * 'cancelled' at delete time go, whatever the browser sent. Stock is left
 * alone: a cancel already settled it (bKash cancels return it, staff cancels
 * leave it to the operator), so a delete must not count it a second time.
 */
if ($method === 'POST' && $action === 'delete_cancelled') {
    orderRequire($role, 'delete');
    $pdo->beginTransaction();
    try {
        $ids = $pdo->query("SELECT order_id FROM orders WHERE status = 'cancelled' LIMIT 1000 FOR UPDATE")->fetchAll(PDO::FETCH_COLUMN);
        if ($ids) {
            $in = implode(',', array_fill(0, count($ids), '?'));
            foreach (['order_timeline', 'purchase_context'] as $table) {
                try {
                    $pdo->prepare("DELETE FROM `$table` WHERE order_id IN ($in)")->execute($ids);
                } catch (PDOException $e) {
                    // An install without this table has nothing to clean up.
                }
            }
            // order_items go with their order (ON DELETE CASCADE).
            $pdo->prepare("DELETE FROM orders WHERE status = 'cancelled' AND order_id IN ($in)")->execute($ids);
        }
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        serverLog('Cancelled-order delete failed: ' . $e->getMessage(), 'ERROR');
        jsonResponse(['success' => false, 'error' => 'Could not delete the cancelled orders.'], 500);
    }
    guardAudit($pdo, $adminId, 'order_delete_cancelled', '', count($ids) . ' deleted');
    serverLog('Cancelled orders deleted: ' . count($ids));
    jsonResponse(['success' => true, 'data' => ['deleted' => count($ids)]]);
}

logAndError('Unknown action', 400);
