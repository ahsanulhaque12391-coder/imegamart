<?php
/**
 * §15 CSV export of the order list.
 *
 * Spreadsheet formula injection: customers control their name, address and
 * email, and a cell that starts with = + - @ is run as a formula by Excel,
 * LibreOffice and Google Sheets when staff open the file (HYPERLINK can leak
 * neighbouring cells; older Excel will launch commands through DDE). Every
 * text cell is neutralised with a leading apostrophe, per OWASP. Money cells
 * are formatted by the server from DECIMAL columns and carry no customer input.
 */
require_once __DIR__ . '/order_workflow.php';

/** Refuse, rather than silently truncate, an export larger than this. */
const ORDER_EXPORT_MAX_ROWS = 20000;

/** Column headers, in row order. Timestamps are Asia/Dhaka wall-clock time. */
const ORDER_EXPORT_HEADERS = [
    'Order #', 'Placed at (Asia/Dhaka)', 'Customer', 'Phone', 'Email', 'District', 'Address', 'Items',
    'Subtotal (BDT)', 'Delivery (BDT)', 'Discount (BDT)', 'Total (BDT)',
    'Payment method', 'Payment status', 'Fulfilment', 'Stored status', 'COD settlement (COD orders only)',
    'Courier', 'Tracking #',
    'Confirmed at', 'Paid at', 'Dispatched at', 'Delivered at', 'Settled at',
];

/**
 * Neutralise one text cell. Stored text may be HTML-encoded by sanitize(), so
 * it is decoded FIRST — otherwise "&#61;cmd" would pass the check and reach
 * the sheet as "=cmd".
 */
function csvSafeCell(string $value): string
{
    $value = html_entity_decode($value, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    // A leading tab/CR/LF, or a formula trigger after any leading whitespace,
    // including the full-width forms some locales accept. preg_match returns
    // false on invalid UTF-8; that is treated as unsafe too.
    $risky = preg_match('/^(?:[\t\r\n]|[\s\x{00A0}\x{3000}]*[=+\-@\x{FF1D}\x{FF0B}\x{FF0D}\x{FF20}])/u', $value);
    return $risky === 0 ? $value : "'" . $value;
}

/**
 * One CSV row, in ORDER_EXPORT_HEADERS order.
 * @param array<string,mixed> $r one row from orderExportStatement()
 * @return string[]
 */
function orderExportRow(array $r, int $dbOffset): array
{
    $text = static function ($v): string {
        return csvSafeCell((string) ($v ?? ''));
    };
    $money = static function ($v): string {
        return number_format((float) ($v ?? 0), 2, '.', '');
    };
    $when = static function ($v) use ($dbOffset): string {
        return orderDbToDhaka($v === null ? null : (string) $v, $dbOffset);
    };
    $isCod = ($r['payment'] ?? '') === 'cod';

    return [
        $text($r['order_id'] ?? ''),
        $when($r['created_at'] ?? null),
        $text($r['customer_name'] ?? ''),
        $text($r['customer_phone'] ?? ''),
        $text($r['customer_email'] ?? ''),
        $text($r['district'] ?? ''),
        $text($r['address'] ?? ''),
        $text($r['items'] ?? ''),
        $money($r['subtotal'] ?? 0),
        $money($r['delivery'] ?? 0),
        $money($r['discount'] ?? 0),
        $money($r['total'] ?? 0),
        $text($r['payment'] ?? ''),
        $text($r['payment_status'] ?? ''),
        fulfilmentState((string) ($r['status'] ?? '')),
        $text($r['status'] ?? ''),
        // Settlement only means something for cash on delivery; a prepaid
        // order reading "not_collected" would look like missing money.
        $isCod ? $text($r['settlement_status'] ?? '') : '',
        $text($r['courier_name'] ?? ''),
        $text($r['tracking_number'] ?? ''),
        $when($r['confirmed_at'] ?? null),
        $when($r['paid_at'] ?? null),
        $when($r['dispatched_at'] ?? null),
        $when($r['delivered_at'] ?? null),
        $when($r['settled_at'] ?? null),
    ];
}

/**
 * The export query: the same filter and sort as the paged list, plus the
 * address and an item summary the list does not carry.
 * @param array{where:string, params:array} $filter from orderListFilter()
 */
function orderExportStatement(PDO $pdo, array $filter, string $orderBy): PDOStatement
{
    // GROUP_CONCAT truncates at 1024 bytes by default — about 300 Bangla
    // characters — which would silently cut a large order's item list.
    $pdo->exec('SET SESSION group_concat_max_len = 65535');
    $stmt = $pdo->prepare(
        "SELECT o.order_id, o.customer_name, o.customer_phone, o.customer_email, o.district, o.address,
                o.subtotal, o.delivery, o.discount, o.total, o.payment, o.payment_status, o.settlement_status,
                o.status, o.courier_name, o.tracking_number,
                o.created_at, o.confirmed_at, o.paid_at, o.dispatched_at, o.delivered_at, o.settled_at,
                (SELECT GROUP_CONCAT(CONCAT(oi.product_name,
                            IF(oi.variant IS NULL OR oi.variant = '', '', CONCAT(' (', oi.variant, ')')),
                            ' x', oi.quantity) ORDER BY oi.id SEPARATOR '; ')
                   FROM order_items oi WHERE oi.order_id = o.id) AS items
           FROM orders o
          WHERE {$filter['where']} $orderBy"
    );
    $stmt->execute($filter['params']);
    return $stmt;
}
