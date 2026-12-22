<?php
/**
 * Stock through the real endpoints on the local site: checkout takes product
 * and colour, a staff cancel gives both back, and deleting an order never
 * returns stock that is already back or has left the shop.
 */

$hsBase = rtrim(getenv('TEST_BASE_URL') ?: 'http://localhost:8090', '/');
try {
    $hsDb = new PDO('mysql:host=127.0.0.1;dbname=imegamart_local;charset=utf8mb4', 'root', '', [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
} catch (PDOException $e) {
    $hsDb = null;
}
$hsCookies = '';
$hsCsrf = '';
/** @return array{code:int, body:mixed} */
$hsCall = static function (string $method, string $path, ?array $json = null) use ($hsBase, &$hsCookies, &$hsCsrf): array {
    array_map('unlink', glob(sys_get_temp_dir() . '/rate_limits/*.json') ?: []);
    $ch = curl_init($hsBase . $path);
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30, CURLOPT_HEADER => true,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', "Cookie: $hsCookies", "X-CSRF-Token: $hsCsrf"],
    ]);
    if ($json !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($json));
    }
    $raw = (string) curl_exec($ch);
    $head = substr($raw, 0, (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE));
    $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    if (preg_match_all('/^Set-Cookie:\s*((im_admin_token|im_csrf)=([^;]+))/mi', $head, $m, PREG_SET_ORDER)) {
        $hsCookies = implode('; ', array_column($m, 1));
        $hsCsrf = array_column($m, 3, 2)['im_csrf'] ?? '';
    }
    return ['code' => $code, 'body' => json_decode(substr($raw, strlen($head)), true)];
};
if ($hsDb === null || $hsCall('POST', '/api/dev-login.php', [])['code'] !== 200 || $hsCookies === '') {
    T::group('http/order-stock: SKIPPED (no local site with dev-login and database)');
    return;
}

$hsDb->exec('DELETE FROM products WHERE id = 9001');
$hsDb->prepare("INSERT INTO products (id, name, slug, price, stock, variants) VALUES (9001, 'Stock Test', 'stock-test', 300, 6, ?)")
    ->execute(['[{"size":"","color":"Red","stock":2},{"size":"","color":"Blue","stock":4}]']);
$hsCounts = static function () use ($hsDb): array {
    $p = $hsDb->query('SELECT stock, variants FROM products WHERE id = 9001')->fetch();
    return [(int) $p['stock'], json_decode($p['variants'], true)[0]['stock']];
};
$hsOrder = static function (int $quantity = 1) use ($hsCall, $hsDb): array {
    $hsDb->exec('DELETE FROM order_guard_attempts');
    return $hsCall('POST', '/api/orders.php', [
        'customerName' => 'Stock Check', 'customerPhone' => '0171' . random_int(1000000, 9999999), 'district' => 'ঢাকা', 'address' => 'House 1, Road 2',
        'payment' => 'cod', 'items' => [['productId' => '9001', 'quantity' => $quantity, 'variant' => 'Red']],
    ]);
};
$hsStatus = static fn (string $orderId, string $to): int => $hsCall('POST', '/api/admin/orders-manage.php',
    ['action' => 'update', 'orderId' => $orderId, 'dimension' => 'fulfilment', 'to' => $to])['code'];

T::group('http/order-stock: checkout takes it, a staff cancel gives it back');
$hsFirst = $hsOrder(2);
T::same(201, $hsFirst['code'], 'two red ones are ordered');
T::same([4, 0], $hsCounts(), 'product and colour both go down');
T::same(422, $hsOrder()['code'], 'a third red one is refused, although the product still has stock');
T::same(200, $hsStatus($hsFirst['body']['orderId'], 'cancelled'), 'staff cancel the order');
T::same([6, 2], $hsCounts(), 'both are back');
T::same(200, $hsCall('DELETE', '/api/orders.php?id=' . $hsFirst['body']['orderId'])['code'], 'the cancelled order is deleted');
T::same([6, 2], $hsCounts(), 'without returning the stock a second time');

T::group('http/order-stock: deleting');
$hsOpen = $hsOrder();
$hsCall('DELETE', '/api/orders.php?id=' . $hsOpen['body']['orderId']);
T::same([6, 2], $hsCounts(), 'an order still in the shop gives its stock back');
$hsSent = $hsOrder();
foreach (['confirmed', 'processing', 'ready_to_ship', 'dispatched', 'delivered'] as $hsTo) {
    $hsStatus($hsSent['body']['orderId'], $hsTo);
}
$hsCall('DELETE', '/api/orders.php?id=' . $hsSent['body']['orderId']);
T::same([5, 1], $hsCounts(), 'a delivered one does not: those goods are sold');

T::group('http/order-stock: the status has one way in');
$hsPut = $hsOrder();
T::same(400, $hsCall('PUT', '/api/orders.php', ['orderId' => $hsPut['body']['orderId'], 'status' => 'cancelled'])['code'], 'the old update call no longer changes it');
T::same(200, $hsCall('PUT', '/api/orders.php', ['orderId' => $hsPut['body']['orderId'], 'trackingNumber' => 'TRK1'])['code'], 'and still saves a tracking number');
$hsCall('DELETE', '/api/orders.php?id=' . $hsPut['body']['orderId']);

$hsDb->exec('DELETE FROM products WHERE id = 9001');
