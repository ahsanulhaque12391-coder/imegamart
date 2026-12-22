<?php
/**
 * §15 order management: fulfilment transitions, payment/settlement as separate
 * dimensions, and Asia/Dhaka date filtering over UTC-ish stored timestamps.
 *
 * Three deliberately independent dimensions. Conflating them is how shops end
 * up calling a dispatched parcel "paid" and pending COD "revenue":
 *   fulfilment : received -> confirmed -> processing -> ready -> dispatched -> delivered
 *   payment    : pending | paid | failed | partially_refunded | refunded
 *   settlement : (COD only) not_collected -> collected_by_courier -> settled_to_merchant
 */
require_once __DIR__ . '/db_time.php';
require_once __DIR__ . '/logger.php';

/** The shop's display and filter timezone. Storage stays as-is; see below. */
const ORDER_TZ = 'Asia/Dhaka';

/**
 * Fulfilment states, mapped onto the statuses already in the `orders` table so
 * no existing row has to be rewritten.
 */
const FULFILMENT_STATES = [
    // stored status -> state
    'pending'    => 'received',
    'received'   => 'received',
    'confirmed'  => 'confirmed',
    'processing' => 'processing',
    'packing'    => 'processing',
    'ready'      => 'ready_to_ship',
    'shipped'    => 'dispatched',
    'dispatched' => 'dispatched',
    'delivered'  => 'delivered',
    'cancelled'  => 'cancelled',
    'returned'   => 'returned',
    // Identity entries so normalising an already-normalised value is a no-op.
    // Without this, fulfilmentState('ready_to_ship') fell through to the
    // 'received' default — the one state name that is not also a stored status —
    // and every ready_to_ship -> dispatched move was refused.
    'ready_to_ship' => 'ready_to_ship',
];

/** Which fulfilment moves are legal. A bulk action may not skip these. */
const FULFILMENT_TRANSITIONS = [
    'received'      => ['confirmed', 'cancelled'],
    'confirmed'     => ['processing', 'cancelled'],
    'processing'    => ['ready_to_ship', 'cancelled'],
    'ready_to_ship' => ['dispatched', 'cancelled'],
    'dispatched'    => ['delivered', 'returned'],
    'delivered'     => ['returned'],
    'cancelled'     => [],
    'returned'      => [],
];

/**
 * SQL for "the shop phoned the customer and confirmed the order". Only these
 * count as sales, in every figure the admin shows: an order nobody confirmed
 * yet may be fake, and a cancelled or returned one is no sale any more.
 * The same moment sends the Purchase to Meta, TikTok and GA4.
 */
const ORDER_CONFIRMED_SQL = "status IN ('confirmed','processing','packing','ready','ready_to_ship','shipped','dispatched','delivered')";

const PAYMENT_STATES = ['pending', 'paid', 'failed', 'partially_refunded', 'refunded'];

/** COD settlement is about money reaching the merchant, not about delivery. */
const SETTLEMENT_STATES = ['not_collected', 'collected_by_courier', 'settled_to_merchant'];

function orderWorkflowSchema(PDO $pdo): void
{
    // Additive columns; every existing order keeps its current `status`.
    foreach ([
        ['payment_status', "ADD COLUMN payment_status VARCHAR(24) NOT NULL DEFAULT 'pending' AFTER payment"],
        ['settlement_status', "ADD COLUMN settlement_status VARCHAR(24) NOT NULL DEFAULT 'not_collected' AFTER payment_status"],
        ['confirmed_at', "ADD COLUMN confirmed_at DATETIME DEFAULT NULL"],
        ['paid_at', "ADD COLUMN paid_at DATETIME DEFAULT NULL"],
        ['dispatched_at', "ADD COLUMN dispatched_at DATETIME DEFAULT NULL"],
        ['delivered_at', "ADD COLUMN delivered_at DATETIME DEFAULT NULL"],
        ['closed_at', "ADD COLUMN closed_at DATETIME DEFAULT NULL"],
        ['settled_at', "ADD COLUMN settled_at DATETIME DEFAULT NULL"],
        ['assigned_to', "ADD COLUMN assigned_to INT DEFAULT NULL"],
        ['row_version', "ADD COLUMN row_version INT NOT NULL DEFAULT 1"],
    ] as [$column, $ddl]) {
        try {
            $check = $pdo->prepare(
                'SELECT 1 FROM information_schema.columns
                  WHERE table_schema = DATABASE() AND table_name = "orders" AND column_name = ? LIMIT 1'
            );
            $check->execute([$column]);
            if (!$check->fetch()) {
                $pdo->exec("ALTER TABLE orders $ddl");
            }
        } catch (PDOException $e) {
            /* a concurrent migration may have added it */
        }
    }

    // Units this line still holds from stock; see order_stock.php.
    try {
        $check = $pdo->query("SELECT 1 FROM information_schema.columns
              WHERE table_schema = DATABASE() AND table_name = 'order_items' AND column_name = 'stock_taken' LIMIT 1");
        if (!$check->fetch()) {
            $pdo->exec('ALTER TABLE order_items ADD COLUMN stock_taken INT DEFAULT NULL');
        }
    } catch (PDOException $e) {
        /* a concurrent migration may have added it */
    }

    $pdo->exec("CREATE TABLE IF NOT EXISTS order_timeline (
        id INT AUTO_INCREMENT PRIMARY KEY,
        order_id VARCHAR(50) NOT NULL,
        actor_id INT DEFAULT NULL,
        actor_label VARCHAR(120) DEFAULT NULL,
        dimension VARCHAR(20) NOT NULL,
        from_value VARCHAR(40) DEFAULT NULL,
        to_value VARCHAR(40) DEFAULT NULL,
        reason VARCHAR(255) DEFAULT NULL,
        internal_note TEXT DEFAULT NULL,
        customer_visible TINYINT(1) NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_timeline_order (order_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    foreach ([
        ['orders', 'idx_orders_payment_status', 'payment_status'],
        ['orders', 'idx_orders_settlement', 'settlement_status'],
        ['orders', 'idx_orders_confirmed_at', 'confirmed_at'],
        ['orders', 'idx_orders_delivered_at', 'delivered_at'],
    ] as [$table, $index, $cols]) {
        try {
            $check = $pdo->prepare(
                'SELECT 1 FROM information_schema.statistics
                  WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ? LIMIT 1'
            );
            $check->execute([$table, $index]);
            if (!$check->fetch()) {
                $pdo->exec("CREATE INDEX `$index` ON `$table` ($cols)");
            }
        } catch (PDOException $e) {
            /* index creation is best effort */
        }
    }
}

/** Normalise a stored `status` into a fulfilment state. */
function fulfilmentState(string $status): string
{
    return FULFILMENT_STATES[strtolower(trim($status))] ?? 'received';
}

function fulfilmentCanTransition(string $from, string $to): bool
{
    $from = fulfilmentState($from);
    return in_array($to, FULFILMENT_TRANSITIONS[$from] ?? [], true);
}

/**
 * Which stored `status` value a fulfilment state writes back, so existing
 * queries and the admin list keep working unchanged.
 */
function fulfilmentStatusValue(string $state): string
{
    static $map = [
        'received' => 'pending', 'confirmed' => 'confirmed', 'processing' => 'processing',
        'ready_to_ship' => 'ready', 'dispatched' => 'shipped', 'delivered' => 'delivered',
        'cancelled' => 'cancelled', 'returned' => 'returned',
    ];
    return $map[$state] ?? 'pending';
}

/** The timestamp column a fulfilment state stamps, if any. */
function fulfilmentTimestampColumn(string $state): ?string
{
    static $map = [
        'confirmed' => 'confirmed_at', 'dispatched' => 'dispatched_at',
        'delivered' => 'delivered_at', 'cancelled' => 'closed_at', 'returned' => 'closed_at',
    ];
    return $map[$state] ?? null;
}

// ── Asia/Dhaka date handling ────────────────────────────────────────────────

/**
 * Turn a named range or a pair of user dates into a HALF-OPEN database range.
 *
 * The dates a user picks are Dhaka dates and are inclusive: "1st to 5th" must
 * include everything on the 5th. Implemented as `>= start AND < end` with end
 * set to the start of the following day, so 23:59:59.999 is never dropped and
 * no BETWEEN rounding error creeps in.
 *
 * Stored timestamps are compared in the database's own clock (see db_time.php),
 * because that is what NOW() and the existing rows use. Legacy rows are NOT
 * rewritten — shifting historical dates on an assumption would corrupt them.
 *
 * @return array{start:string, end:string, label:string}
 */
/** A real calendar date in YYYY-MM-DD, not merely something shaped like one. */
function orderValidDate(string $value): bool
{
    if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $value, $m)) {
        return false;
    }
    return checkdate((int) $m[2], (int) $m[3], (int) $m[1]);
}

function orderDateRange(PDO $pdo, string $preset, string $fromDate = '', string $toDate = ''): array
{
    $tz = new DateTimeZone(ORDER_TZ);
    $nowDhaka = new DateTimeImmutable('now', $tz);

    $startDhaka = null;
    $endDhaka = null;   // exclusive

    switch ($preset) {
        case 'today':
            $startDhaka = $nowDhaka->setTime(0, 0, 0);
            $endDhaka = $startDhaka->modify('+1 day');
            break;
        case 'yesterday':
            $startDhaka = $nowDhaka->setTime(0, 0, 0)->modify('-1 day');
            $endDhaka = $startDhaka->modify('+1 day');
            break;
        case 'last7':
            $startDhaka = $nowDhaka->setTime(0, 0, 0)->modify('-6 days');
            $endDhaka = $nowDhaka->setTime(0, 0, 0)->modify('+1 day');
            break;
        case 'last30':
            $startDhaka = $nowDhaka->setTime(0, 0, 0)->modify('-29 days');
            $endDhaka = $nowDhaka->setTime(0, 0, 0)->modify('+1 day');
            break;
        case 'this_month':
            $startDhaka = $nowDhaka->setTime(0, 0, 0)->modify('first day of this month');
            $endDhaka = $startDhaka->modify('+1 month');
            break;
        case 'prev_month':
            $startDhaka = $nowDhaka->setTime(0, 0, 0)->modify('first day of last month');
            $endDhaka = $startDhaka->modify('+1 month');
            break;
        case 'custom':
            // The shape check is not enough: "2026-13-99" matches the pattern
            // but is not a real date, and DateTimeImmutable throws on it — an
            // uncaught 500 driven straight from a query string.
            if (!orderValidDate($fromDate) || !orderValidDate($toDate)) {
                return ['start' => '', 'end' => '', 'label' => 'all'];
            }
            try {
                $startDhaka = new DateTimeImmutable($fromDate . ' 00:00:00', $tz);
                // Inclusive end date -> start of the NEXT day, exclusive.
                $endDhaka = (new DateTimeImmutable($toDate . ' 00:00:00', $tz))->modify('+1 day');
            } catch (Exception $e) {
                return ['start' => '', 'end' => '', 'label' => 'all'];
            }
            if ($endDhaka <= $startDhaka) {
                return ['start' => '', 'end' => '', 'label' => 'all'];
            }
            break;
        default:
            return ['start' => '', 'end' => '', 'label' => 'all'];
    }

    // Express the Dhaka boundaries in the database's clock.
    $offset = dbClockOffset($pdo);
    $toDb = static function (DateTimeImmutable $d) use ($offset): string {
        return date('Y-m-d H:i:s', $d->getTimestamp() + $offset);
    };

    return ['start' => $toDb($startDhaka), 'end' => $toDb($endDhaka), 'label' => $preset];
}

/**
 * Which timestamp a filter is measured against. Only columns that actually
 * exist are offered, so a filter can never silently match nothing.
 */
const ORDER_DATE_BASES = [
    'placed'     => 'created_at',
    'confirmed'  => 'confirmed_at',
    'paid'       => 'paid_at',
    'dispatched' => 'dispatched_at',
    'delivered'  => 'delivered_at',
    'closed'     => 'closed_at',
    'settled'    => 'settled_at',
];

function orderDateColumn(string $basis): string
{
    return ORDER_DATE_BASES[$basis] ?? 'created_at';
}

/** Sortable columns, whitelisted — never interpolate a user-supplied sort. */
const ORDER_SORT_FIELDS = [
    'created_at' => 'created_at',
    'total' => 'total',
    'status' => 'status',
    'payment_status' => 'payment_status',
    'customer_name' => 'customer_name',
    'delivered_at' => 'delivered_at',
];

function orderSortColumn(string $field): string
{
    return ORDER_SORT_FIELDS[$field] ?? 'created_at';
}

/** A query-string value as a string; `?status[]=x` arrays are ignored, not cast to "Array". */
function orderQueryString(array $q, string $key, string $default = ''): string
{
    return isset($q[$key]) && is_string($q[$key]) ? $q[$key] : $default;
}

/** Whitelisted ORDER BY, tie-broken on id so paging is stable when timestamps collide. */
function orderListOrderBy(array $q): string
{
    $field = orderSortColumn(orderQueryString($q, 'sort', 'created_at'));
    $dir = strtolower(orderQueryString($q, 'dir', 'desc')) === 'asc' ? 'ASC' : 'DESC';
    return "ORDER BY `$field` $dir, id $dir";
}

/**
 * The order-list filter, shared by the paged list and the CSV export so an
 * export contains exactly the orders the same filter shows on screen.
 *
 * @param array<string,mixed> $q query-string parameters
 * @return array{where:string, params:array, basis:string, dateColumn:string, range:array}
 */
function orderListFilter(PDO $pdo, array $q): array
{
    $basis = orderQueryString($q, 'dateBasis', 'placed');
    if (!isset(ORDER_DATE_BASES[$basis])) {
        $basis = 'placed';
    }
    $dateColumn = orderDateColumn($basis);
    $range = orderDateRange(
        $pdo,
        orderQueryString($q, 'range', 'all'),
        orderQueryString($q, 'from'),
        orderQueryString($q, 'to')
    );

    $where = ['1=1'];
    $params = [];

    if ($range['start'] !== '') {
        // Half-open: >= start AND < end. An inclusive end date is expressed as
        // the start of the next day, so 23:59 is never dropped.
        $where[] = "`$dateColumn` >= ? AND `$dateColumn` < ?";
        $params[] = $range['start'];
        $params[] = $range['end'];
    }

    $status = orderQueryString($q, 'status');
    if ($status !== '' && $status !== 'all') {
        $where[] = 'status = ?';
        $params[] = $status;
    }

    $paymentStatus = orderQueryString($q, 'paymentStatus');
    if ($paymentStatus !== '' && in_array($paymentStatus, PAYMENT_STATES, true)) {
        $where[] = 'payment_status = ?';
        $params[] = $paymentStatus;
    }

    $settlement = orderQueryString($q, 'settlement');
    if ($settlement !== '' && in_array($settlement, SETTLEMENT_STATES, true)) {
        $where[] = 'settlement_status = ?';
        $params[] = $settlement;
    }

    $paymentMethod = orderQueryString($q, 'paymentMethod');
    if ($paymentMethod !== '' && in_array($paymentMethod, ALLOWED_PAYMENT_METHODS, true)) {
        $where[] = 'payment = ?';
        $params[] = $paymentMethod;
    }

    // Same normalisation as config.php's sanitize(), which this file cannot include.
    $courier = mb_substr(
        htmlspecialchars(strip_tags(trim(orderQueryString($q, 'courier'))), ENT_QUOTES | ENT_HTML5, 'UTF-8'),
        0,
        50
    );
    if ($courier !== '') {
        $where[] = 'courier_name = ?';
        $params[] = $courier;
    }

    $assigned = orderQueryString($q, 'assignedTo');
    if ($assigned !== '') {
        if ($assigned === 'unassigned') {
            $where[] = 'assigned_to IS NULL';
        } elseif (ctype_digit($assigned)) {
            $where[] = 'assigned_to = ?';
            $params[] = (int) $assigned;
        }
    }

    // Server-side search across reference, phone, name and optional email.
    $search = trim(orderQueryString($q, 'search'));
    if ($search !== '') {
        $search = mb_substr($search, 0, 120);
        $where[] = '(order_id LIKE ? OR customer_phone LIKE ? OR customer_name LIKE ? OR customer_email LIKE ?)';
        $like = '%' . $search . '%';
        array_push($params, $like, $like, $like, $like);
    }

    return [
        'where' => implode(' AND ', $where),
        'params' => $params,
        'basis' => $basis,
        'dateColumn' => $dateColumn,
        'range' => $range,
    ];
}

/**
 * The other orders placed with the same TxnID. One payment pays for one order,
 * so a repeat has to be seen before anyone confirms it.
 *
 * @param array<int|string, string> $txnByOrder order number => TxnID
 * @return array<int|string, list<array{orderId: string, fulfilment: string}>> only the orders that have a twin
 */
function otherOrdersWithTxn(PDO $pdo, array $txnByOrder): array
{
    $txnByOrder = array_map('strtoupper', array_filter($txnByOrder));
    if (!$txnByOrder) {
        return [];
    }
    $txns = array_values(array_unique($txnByOrder));
    $stmt = $pdo->prepare('SELECT order_id, status, UPPER(payment_txn_id) AS txn FROM orders
        WHERE payment_txn_id IN (' . implode(',', array_fill(0, count($txns), '?')) . ') ORDER BY id');
    $stmt->execute($txns);
    $found = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $others = [];
    foreach ($txnByOrder as $orderId => $txn) {
        foreach ($found as $o) {
            if ($o['txn'] === $txn && $o['order_id'] !== (string) $orderId) {
                $others[$orderId][] = ['orderId' => $o['order_id'], 'fulfilment' => fulfilmentState((string) $o['status'])];
            }
        }
    }
    return $others;
}

/**
 * Render a stored (database-clock) timestamp as Asia/Dhaka wall-clock time —
 * the exact inverse of the conversion orderDateRange() applies.
 */
function orderDbToDhaka(?string $stored, int $dbOffset): string
{
    if ($stored === null || $stored === '' || strncmp($stored, '0000-00-00', 10) === 0) {
        return '';
    }
    $ts = strtotime($stored);
    if ($ts === false) {
        return '';
    }
    return (new DateTimeImmutable('@' . ($ts - $dbOffset)))
        ->setTimezone(new DateTimeZone(ORDER_TZ))
        ->format('Y-m-d H:i:s');
}

/** Append one timeline entry. Internal notes stay out of customer-visible text. */
function orderTimelineAdd(
    PDO $pdo,
    string $orderId,
    ?int $actorId,
    string $actorLabel,
    string $dimension,
    ?string $from,
    ?string $to,
    string $reason = '',
    string $internalNote = '',
    bool $customerVisible = false
): void {
    try {
        $pdo->prepare(
            "INSERT INTO order_timeline
                (order_id, actor_id, actor_label, dimension, from_value, to_value, reason, internal_note, customer_visible)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
        )->execute([
            $orderId, $actorId, mb_substr($actorLabel, 0, 120), $dimension,
            $from, $to, mb_substr($reason, 0, 255), $internalNote, $customerVisible ? 1 : 0,
        ]);
    } catch (PDOException $e) {
        serverLog('Order timeline write failed: ' . $e->getMessage(), 'WARN');
    }
}
