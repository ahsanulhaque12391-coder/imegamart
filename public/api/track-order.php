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

// Customers copy "#26400" from the email/confirmation: accept the hash.
$orderId = ltrim(sanitize($_GET['order_id'] ?? '', 50), '#');
$phone = preg_replace('/[^0-9]/', '', sanitize($_GET['phone'] ?? '', 20));

if (!$phone) {
    jsonResponse(['error' => 'Enter your phone number'], 400);
}

if (!preg_match('/^01[3-9]\d{8}$/', $phone)) {
    jsonResponse(['error' => 'Enter a valid phone number'], 400);
}

$pdo = getDB();

require_once __DIR__ . '/utils/order_view.php';

define('TRACK_ORDER_COLUMNS', trackOrderColumns($pdo));

// If order_id provided, return single order
if ($orderId) {
    $stmt = $pdo->prepare('SELECT ' . TRACK_ORDER_COLUMNS . ' FROM orders WHERE order_id = ? AND customer_phone = ?');
    $stmt->execute([$orderId, $phone]);
    $order = $stmt->fetch();

    if (!$order) {
        jsonResponse(['error' => 'Order not found. Check the order ID and phone number.'], 404);
    }

    jsonResponse(['success' => true, 'order' => trackOrderDetail($order, trackOrderItems($pdo, (int) $order['id']))]);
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
