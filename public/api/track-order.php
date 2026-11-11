<?php
/**
 * Order Tracking API — Public
 * Allows customers to check order status by phone (optionally with order_id)
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/rate_limit.php';

$method = $_SERVER['REQUEST_METHOD'];

if ($method !== 'GET') {
    jsonResponse(['error' => 'Method not allowed'], 405);
}

rateLimit('track_order', 20, 60);

$orderId = sanitize($_GET['order_id'] ?? '', 50);
$phone = preg_replace('/[^0-9]/', '', sanitize($_GET['phone'] ?? '', 20));

if (!$phone) {
    jsonResponse(['error' => 'Enter your phone number'], 400);
}

if (!preg_match('/^01[3-9]\d{8}$/', $phone)) {
    jsonResponse(['error' => 'Enter a valid phone number'], 400);
}

$pdo = getDB();

/**
 * Everything the customer typed on the checkout form, read back to them.
 *
 * The caller has already proved they hold BOTH the order reference and the
 * phone the order was placed with, so this is the customer reading their own
 * submission — the delivery address they entered, the thana they picked, the
 * wallet number and transaction id they sent. Being able to check those
 * without phoning the shop is the point.
 *
 * Nothing internal is included: no notes, no ad click ids, no settlement
 * state, no row version, no courier cost.
 */
function trackOrderDetail(array $order, array $items): array
{
    $zoneLabels = ['inside_dhaka' => 'Inside Dhaka', 'outside_dhaka' => 'Outside Dhaka'];
    $zone = (string) ($order['delivery_zone'] ?? '');

    return [
        'orderId' => $order['order_id'],
        // ── What they filled in ──
        'customerName' => $order['customer_name'],
        'customerPhone' => $order['customer_phone'],
        'customerEmail' => (string) ($order['customer_email'] ?? ''),
        'address' => (string) ($order['address'] ?? ''),
        'deliveryArea' => (string) ($order['delivery_area'] ?? ''),
        'district' => $order['district'],
        'deliveryZone' => $zone,
        'deliveryZoneLabel' => $zoneLabels[$zone] ?? '',
        // ── What it cost ──
        'subtotal' => floatval($order['subtotal']),
        'delivery' => floatval($order['delivery']),
        'discount' => floatval($order['discount'] ?? 0),
        'total' => floatval($order['total']),
        'couponCode' => (string) ($order['coupon_code'] ?? ''),
        // ── How they paid ──
        'payment' => $order['payment'],
        'paymentStatus' => (string) ($order['payment_status'] ?? 'pending'),
        // Their own send-money evidence, so they can check we received what
        // they actually sent.
        'paymentPhone' => (string) ($order['payment_phone'] ?? ''),
        'paymentTxnId' => (string) ($order['payment_txn_id'] ?? ''),
        // ── Where it is ──
        'status' => $order['status'],
        'trackingNumber' => $order['tracking_number'],
        'courierName' => $order['courier_name'],
        'createdAt' => $order['created_at'],
        'confirmedAt' => $order['confirmed_at'] ?? null,
        'paidAt' => $order['paid_at'] ?? null,
        'dispatchedAt' => $order['dispatched_at'] ?? null,
        'deliveredAt' => $order['delivered_at'] ?? null,
        'items' => $items,
    ];
}

// Columns the two branches below both read. Columns added after the first install are selected only where this database
// already has them: naming a missing one 500s the whole page (live, 2026-10-14,
// on delivery_area). trackOrderDetail() defaults every optional field.
$trackOrderColumns = 'id, order_id, customer_name, customer_phone, district, address, subtotal,
    delivery, total, payment, status, tracking_number, courier_name, created_at';
$existingOrderColumns = $pdo->query('SHOW COLUMNS FROM orders')->fetchAll(PDO::FETCH_COLUMN);
foreach (['customer_email', 'delivery_area', 'delivery_zone', 'discount', 'coupon_code', 'payment_status',
          'payment_phone', 'payment_txn_id', 'confirmed_at', 'paid_at', 'dispatched_at', 'delivered_at'] as $optional) {
    if (in_array($optional, $existingOrderColumns, true)) {
        $trackOrderColumns .= ", $optional";
    }
}
define('TRACK_ORDER_COLUMNS', $trackOrderColumns);

// If order_id provided, return single order
if ($orderId) {
    $stmt = $pdo->prepare('SELECT ' . TRACK_ORDER_COLUMNS . ' FROM orders WHERE order_id = ? AND customer_phone = ?');
    $stmt->execute([$orderId, $phone]);
    $order = $stmt->fetch();

    if (!$order) {
        jsonResponse(['error' => 'Order not found. Check the order ID and phone number.'], 404);
    }

    $itemStmt = $pdo->prepare("SELECT product_name, variant, quantity, price, total FROM order_items WHERE order_id = ?");
    $itemStmt->execute([$order['id']]);
    $items = $itemStmt->fetchAll();

    jsonResponse(['success' => true, 'order' => trackOrderDetail($order, $items)]);
}

// Phone only — a SUMMARY list. A phone number alone is not proof of identity
// (anyone can type a number), so this never returns a name, address, email or
// payment details, and no order number either: only date, status, total and
// item count. Full details come from the branch above, which needs the order
// ID from the customer's SMS. Not even a masked ID goes out — the ID has six
// random characters, and whatever a mask shows is taken off the guessing.
$stmt = $pdo->prepare('SELECT id, status, total, created_at FROM orders WHERE customer_phone = ? ORDER BY created_at DESC LIMIT 20');
$stmt->execute([$phone]);
$rows = $stmt->fetchAll();

if (!$rows) {
    jsonResponse(['error' => 'No orders found for this phone number.'], 404);
}

$countStmt = $pdo->prepare("SELECT COALESCE(SUM(quantity), 0) FROM order_items WHERE order_id = ?");
$orders = [];
foreach ($rows as $order) {
    $countStmt->execute([$order['id']]);
    $orders[] = [
        'status' => $order['status'],
        'total' => floatval($order['total']),
        'createdAt' => $order['created_at'],
        'itemCount' => (int) $countStmt->fetchColumn(),
    ];
}

jsonResponse([
    'success' => true,
    'orders' => $orders,
]);
