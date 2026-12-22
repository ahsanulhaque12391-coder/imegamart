<?php
/**
 * Order Tracking API — Public
 * Allows customers to check order status by phone (optionally with order_id).
 * Name, address, e-mail and payment details are shown in full only while the
 * visitor is signed in, by SMS code, with the phone the order was placed with.
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/rate_limit.php';
require_once __DIR__ . '/utils/customer_session.php';
require_once __DIR__ . '/utils/order_guard.php';
require_once __DIR__ . '/utils/order_view.php';

/** Wrong order numbers allowed per phone and hour, all visitors together. */
const TRACK_MISSES_PER_HOUR = 10;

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

// If order_id provided, return single order
if ($orderId) {
    $verified = (customerSession($pdo)['phone'] ?? null) === $phone;
    if (!$verified && guardActiveCooldown($pdo, 'track', $phone) > 0) {
        jsonResponse(['error' => 'Too many wrong order numbers for this phone. Try again in an hour, or log in with an SMS code to see your orders.'], 429);
    }

    $stmt = $pdo->prepare('SELECT ' . trackOrderColumns($pdo) . ' FROM orders WHERE order_id = ? AND customer_phone = ?');
    $stmt->execute([$orderId, $phone]);
    $order = $stmt->fetch();

    if (!$order) {
        // The limit per visitor above does not stop someone who changes address
        // while trying numbers; this one follows the phone.
        guardRollWindow($pdo, 'track', $phone, 'order_id_miss', 3600);
        $tries = guardRecordAttempt($pdo, 'track', $phone, 'order_id_miss', trustedClientIpLabel());
        if ((int) $tries['attempt_count'] >= TRACK_MISSES_PER_HOUR) {
            guardApplyCooldown($pdo, 'track', $phone, 'order_id_miss', 3600);
        }
        jsonResponse(['error' => 'Order not found. Check the order ID and phone number.'], 404);
    }

    $items = trackOrderItems($pdo, (int) $order['id']);
    jsonResponse([
        'success' => true,
        'order' => $verified ? trackOrderDetail($order, $items) : trackOrderPublicDetail($order, $items),
        'verified' => $verified,
    ]);
}

// Phone only — a SUMMARY list. A phone number alone is not proof of identity
// (anyone can type a number), so this never returns a name, address, email or
// payment details, and no order number either: only date, status, total and
// item count. More comes from the branch above, which needs the order ID.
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
