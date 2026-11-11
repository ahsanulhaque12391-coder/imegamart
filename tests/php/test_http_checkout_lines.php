<?php
/**
 * Checkout over HTTP against the local site: every line is resolved from the
 * catalogue, quantities are whole numbers within limits, options must exist,
 * forged prices/names/totals change nothing, and a refused request writes no
 * order, no stock change and no message.
 */

$clBase = rtrim(getenv('TEST_BASE_URL') ?: 'http://localhost:8090', '/');

/** @return array{code:int, body:mixed} */
$clPost = static function (string $url, array $payload): array {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 20,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        CURLOPT_POSTFIELDS => json_encode($payload),
    ]);
    $raw = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    return ['code' => $code, 'body' => $raw === false ? null : json_decode($raw, true)];
};

try {
    $clDb = new PDO('mysql:host=127.0.0.1;dbname=imegamart_local;charset=utf8mb4', 'root', '', [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    testTopUpLocalStock($clDb);
} catch (PDOException $e) {
    $clDb = null;
}
$ping = @file_get_contents("$clBase/api/products.php?slug=led-desk-lamp");
if ($clDb === null || $ping === false) {
    T::group('http/checkout: SKIPPED (no local site and database)');
    return;
}

// This suite deliberately sends many orders; reset the local limits first.
foreach (glob(sys_get_temp_dir() . '/rate_limits/*.json') ?: [] as $file) {
    @unlink($file);
}
$clDb->exec('DELETE FROM order_guard_attempts');

$product = $clDb->query('SELECT id, name, price, stock, variants FROM products WHERE id = 102')->fetch();
$freshPhone = static function (): string {
    return sprintf('0171%07d', random_int(1000000, 9999999));
};
$body = static function (string $phone, array $items, array $extra = []): array {
    return array_merge([
        'customerName' => 'চেকআউট টেস্ট', 'customerPhone' => $phone, 'district' => 'ঢাকা',
        'address' => 'পরীক্ষামূলক ঠিকানা', 'payment' => 'cod', 'items' => $items,
    ], $extra);
};
$ordersFor = static function (string $phone) use ($clDb): int {
    $s = $clDb->prepare('SELECT COUNT(*) FROM orders WHERE customer_phone = ?');
    $s->execute([$phone]);
    return (int) $s->fetchColumn();
};
$stockOf = static function () use ($clDb): int {
    return (int) $clDb->query('SELECT stock FROM products WHERE id = 102')->fetchColumn();
};

T::group('http/checkout: malformed quantities and options are refused, and nothing is written');
foreach ([
    'a fractional quantity' => [['productId' => 102, 'quantity' => 2.5]],
    'a zero quantity' => [['productId' => 102, 'quantity' => 0]],
    'a negative quantity' => [['productId' => 102, 'quantity' => -4]],
    'a quantity above 100' => [['productId' => 102, 'quantity' => 101]],
    'an option on a product that has none' => [['productId' => 102, 'quantity' => 1, 'variant' => 'XL / Gold']],
    'a product that does not exist' => [['productId' => 999999, 'quantity' => 1]],
] as $label => $items) {
    $phone = $freshPhone();
    $stockBefore = $stockOf();
    $res = $clPost("$clBase/api/orders.php", $body($phone, $items));
    T::same(422, $res['code'], "$label is refused with 422");
    T::same(false, isset($res['body']['orderId']), "$label creates no order id");
    T::same(0, $ordersFor($phone), "$label writes no order row");
    T::same($stockBefore, $stockOf(), "$label changes no stock");
}

T::group('http/checkout: a valid product with a forged price, name and total is charged the catalogue price');
$phone = $freshPhone();
$res = $clPost("$clBase/api/orders.php", $body($phone, [[
    'productId' => 102, 'quantity' => 2, 'price' => 1, 'productName' => 'FORGED iPhone 15',
]], ['subtotal' => 2, 'total' => 2, 'delivery' => 0, 'discount' => 5000, 'note' => 'Call at the gate <script>x</script>']));
T::same(201, $res['code'], 'the order is accepted');
if (isset($res['body']['orderId'])) {
    $row = $clDb->prepare('SELECT o.subtotal, o.discount, o.total, o.notes, oi.price, oi.quantity, oi.product_name
                             FROM orders o JOIN order_items oi ON oi.order_id = o.id WHERE o.order_id = ?');
    $row->execute([$res['body']['orderId']]);
    $line = $row->fetch();
    T::same(round((float) $product['price'] * 2, 2), (float) $line['subtotal'], 'the subtotal is catalogue price × quantity');
    T::same((float) $product['price'], (float) $line['price'], 'each unit is the catalogue price, not ৳1');
    T::same(0.0, (float) $line['discount'], 'a client "discount" is ignored (no coupon, no discount)');
    T::same(true, (float) $line['total'] > 2, 'the total is the server total, not the client\'s ৳2');
    T::same(false, strpos((string) $line['product_name'], 'FORGED') !== false, 'the forged name is not stored');
    T::same((float) $res['body']['total'], (float) $line['total'], 'the response reports the stored total');
    T::same('Customer note: Call at the gate x', $line['notes'], 'the customer note is stored for the admin, without markup');
}

T::group('http/checkout: bKash gateway mode exists only when the gateway is really enabled');
$enabled = (bool) $clDb->query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'payment_settings'")->fetchColumn()
    && (bool) $clDb->query("SELECT COUNT(*) FROM payment_settings WHERE gateway_name = 'bkash' AND is_enabled = 1")->fetchColumn();
if (!$enabled) {
    $phone = $freshPhone();
    $res = $clPost("$clBase/api/orders.php", $body($phone, [['productId' => 102, 'quantity' => 1]], ['payment' => 'bkash', 'paymentMode' => 'gateway']));
    T::same(422, $res['code'], 'a gateway order is refused while bKash is not enabled');
    T::same('gateway_unavailable', $res['body']['code'] ?? '', 'with a reason code');
    T::same(0, $ordersFor($phone), 'and no order is written');
} else {
    T::same(true, true, '(skipped: bKash is enabled on this machine)');
}
T::group('http/checkout: a Send Money order still needs its sender number and TxnID');
$phone = $freshPhone();
$res = $clPost("$clBase/api/orders.php", $body($phone, [['productId' => 102, 'quantity' => 1]], ['payment' => 'bkash']));
T::same(400, $res['code'], 'a manual bKash order without TxnID is refused');
T::same(0, $ordersFor($phone), 'and no order is written');
