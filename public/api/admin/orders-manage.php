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
require_once __DIR__ . '/../utils/order_change.php';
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
                COALESCE(SUM(CASE WHEN payment = 'cod' AND payment_status <> 'paid' AND settlement_status <> 'settled_to_merchant'
                                   AND " . ORDER_CONFIRMED_SQL . " AND NOT " . ORDER_TEST_SQL . " THEN total ELSE 0 END), 0) AS pending_cod,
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
     * Only confirmed orders count (ORDER_CONFIRMED_SQL): an order nobody
     * phoned yet, a cancelled or a returned one sold no goods. The shop's own
     * test orders (ORDER_TEST_SQL) are left out too.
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
                 WHERE $whereSql AND o." . ORDER_CONFIRMED_SQL . " AND NOT " . ORDER_TEST_SQL . "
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
                subtotal, delivery, discount, total, payment, payment_txn_id, payment_status, settlement_status,
                status, courier_name, tracking_number, assigned_to, row_version,
                created_at, confirmed_at, paid_at, dispatched_at, delivered_at, settled_at
           FROM orders WHERE $whereSql $orderSql LIMIT $perPage OFFSET $offset"
    );
    $listStmt->execute($params);
    $found = $listStmt->fetchAll();
    $sameTxn = otherOrdersWithTxn($pdo, array_column($found, 'payment_txn_id', 'order_id'));

    $dbOffset = dbClockOffset($pdo);
    $rows = array_map(static function (array $r) use ($dbOffset, $sameTxn): array {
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
            'sameTxn'       => $sameTxn[$r['order_id']] ?? [],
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
    }, $found);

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
            'definition' => 'placedValue = sum of order totals in range. pendingCod = confirmed COD orders whose money has not reached the shop; it is NOT revenue. '
                . 'settledToMerchant counts only money actually settled, never dispatch or delivery.',
        ],
        'profit' => [
            'available'         => empty($profit['unavailable']),
            'goodsRevenue'      => $profit['revenue'],
            'goodsCost'         => $profit['cost'],
            'grossProfit'       => $profit['gross'],
            'ordersCosted'      => $profit['orders_costed'],
            'ordersMissingCost' => $profit['orders_missing_cost'],
            'definition' => 'grossProfit = (item prices - discount) - item costs, for confirmed orders only: '
                . 'not waiting for confirmation, cancelled, returned or test orders. Delivery is excluded on BOTH sides: the shop does not '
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

// ─────────────────────────────── GET: dashboard ─────────────────────────────
// Over EVERY order, not a page of them. Revenue = the totals of confirmed
// orders; those still waiting for the shop's call are shown beside it, never in
// it. Test orders are in no figure. Days are Asia/Dhaka days, by order date.
if ($method === 'GET' && $action === 'dashboard') {
    // One word per order: sale, waiting or closed (cancelled, returned, refused).
    $kind = "CASE WHEN " . ORDER_CONFIRMED_SQL . " THEN 'sale' WHEN status IN ('pending','received') THEN 'waiting' ELSE 'closed' END";
    $real = 'NOT ' . ORDER_TEST_SQL;
    $totals = ['sale' => ['n' => 0, 'value' => 0.0], 'waiting' => ['n' => 0, 'value' => 0.0], 'closed' => ['n' => 0, 'value' => 0.0]];
    foreach ($pdo->query("SELECT $kind AS kind, COUNT(*) AS n, SUM(total) AS value FROM orders WHERE $real GROUP BY kind")->fetchAll() as $r) {
        $totals[$r['kind']] = ['n' => (int) $r['n'], 'value' => round((float) $r['value'], 2)];
    }

    $days = [];
    $today = new DateTimeImmutable('now', new DateTimeZone(ORDER_TZ));
    for ($i = 6; $i >= 0; $i--) {
        $date = $today->modify("-$i days")->format('Y-m-d');
        $days[$date] = ['date' => $date, 'revenue' => 0.0, 'waiting' => 0.0];
    }
    $range = orderDateRange($pdo, 'last7');
    $stmt = $pdo->prepare("SELECT created_at, total, $kind AS kind FROM orders WHERE created_at >= ? AND created_at < ? AND $real");
    $stmt->execute([$range['start'], $range['end']]);
    $dbOffset = dbClockOffset($pdo);
    foreach ($stmt->fetchAll() as $r) {
        $day = substr(orderDbToDhaka($r['created_at'], $dbOffset), 0, 10);
        if (isset($days[$day]) && $r['kind'] !== 'closed') {
            $days[$day][$r['kind'] === 'sale' ? 'revenue' : 'waiting'] += (float) $r['total'];
        }
    }

    jsonResponse(['success' => true, 'data' => [
        'orderCount' => array_sum(array_column($totals, 'n')),
        'confirmedCount' => $totals['sale']['n'],
        'revenue' => $totals['sale']['value'],
        'pendingCount' => $totals['waiting']['n'],
        'pendingValue' => $totals['waiting']['value'],
        'closedCount' => $totals['closed']['n'],
        'last7' => array_values($days),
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
    $dispatched = purchaseDispatchStatuses($pdo, $orderId);
    $purchase = [];
    foreach (PURCHASE_PLATFORMS as $platform) {
        $purchase[$platform] = $dispatched[$platform]['status'] ?? null;
    }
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
        'isTestOrder'   => orderIsTest($o),
        // Per platform: sent | retry | failed | stopped | sending, or null when it got nothing yet.
        'purchase'      => $purchase,
        'subtotal'      => (float) $o['subtotal'],
        'delivery'      => (float) $o['delivery'],
        'discount'      => (float) $o['discount'],
        'total'         => (float) $o['total'],
        'couponCode'    => (string) ($o['coupon_code'] ?? ''),
        'payment'       => (string) $o['payment'],
        'paymentPhone'  => (string) ($o['payment_phone'] ?? ''),
        'paymentTxnId'  => (string) ($o['payment_txn_id'] ?? ''),
        'sameTxn'       => otherOrdersWithTxn($pdo, [$orderId => (string) ($o['payment_txn_id'] ?? '')])[$orderId] ?? [],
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
            'settle' => orderCan($role, 'settle'), 'testPurchase' => $role === 'admin', 'resendPurchase' => $role === 'admin',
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
 * Explicit test-Purchase override (admin only). Test orders never send a
 * Purchase by themselves; this button sends it once, on purpose, so tracking
 * can be verified in Meta/TikTok/GA4. Idempotent per platform: a platform
 * that already received this order's Purchase reports already_sent.
 */
if ($method === 'POST' && $action === 'send_test_purchase') {
    if ($role !== 'admin') {
        logAndError('Only an admin may send a test Purchase.', 403);
    }
    $orderId = sanitize((string) ($data['orderId'] ?? ''), 50);
    if ($orderId === '') {
        logAndError('orderId is required', 400);
    }
    require_once __DIR__ . '/../utils/server_tracking.php';
    $actorLabel = (string) ($authUser['email'] ?? 'admin');
    $result = purchaseDispatchOrder($pdo, $orderId, true, $actorLabel);
    guardAudit($pdo, $adminId, 'send_test_purchase', $orderId,
        $result['reason'] . ' ' . json_encode($result['platforms']));
    jsonResponse(['success' => true, 'data' => [
        'orderId' => $orderId,
        'eventId' => $result['event_id'],
        'reason' => $result['reason'],
        'platforms' => $result['platforms'],
    ]]);
}

/**
 * Send a real order's Purchase again (admin only) to the platforms that have
 * not accepted it, e.g. after an expired access token was replaced. A platform
 * that already has it reports already_sent and gets nothing.
 */
if ($method === 'POST' && $action === 'resend_purchase') {
    if ($role !== 'admin') {
        logAndError('Only an admin may send a Purchase again.', 403);
    }
    $orderId = sanitize((string) ($data['orderId'] ?? ''), 50);
    require_once __DIR__ . '/../utils/server_tracking.php';
    $result = purchaseResend($pdo, $orderId, (string) ($authUser['email'] ?? 'admin'));
    if ($result['event_id'] === '') {
        jsonResponse(['success' => false, 'error' => 'This order is not a sale that can be reported (' . $result['reason'] . ').'], 409);
    }
    guardAudit($pdo, $adminId, 'resend_purchase', $orderId, json_encode($result['platforms']));
    jsonResponse(['success' => true, 'data' => ['platforms' => $result['platforms']]]);
}

/**
 * One-click cleanup of cancelled orders. Only rows whose status is
 * 'cancelled' at delete time go, whatever the browser sent. Stock is left
 * alone: cancelling already gave it back, so a delete must not count it a
 * second time.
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
