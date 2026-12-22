<?php
/**
 * Sales figures on the local site: dashboard, orders page and Money page count
 * confirmed orders only. An order waiting for the shop's call is shown beside
 * the sales, never in them; cancelled, returned and test orders are in neither.
 */
$sfBase = rtrim(getenv('TEST_BASE_URL') ?: 'http://localhost:8090', '/');
try {
    $sfDb = new PDO('mysql:host=127.0.0.1;dbname=imegamart_local;charset=utf8mb4', 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
} catch (PDOException $e) {
    $sfDb = null;
}
$sfLogin = @file_get_contents("$sfBase/api/dev-login.php", false, stream_context_create(['http' => ['method' => 'POST', 'header' => 'Content-Type: application/json', 'content' => '{}']]));
$sfCookie = preg_match('/im_admin_token=[^;]+/', implode("\n", $http_response_header ?? []), $m) ? $m[0] : '';
if ($sfDb === null || $sfLogin === false || $sfCookie === '') {
    T::group('http/sales-figures: SKIPPED (no local site with dev-login and database)');
    return;
}
$sfGet = static fn (string $query): array => json_decode((string) file_get_contents("$sfBase/api/admin/orders-manage.php?$query", false,
    stream_context_create(['http' => ['header' => "Cookie: $sfCookie"]])), true)['data'];

$sfDb->exec("DELETE FROM orders WHERE order_id LIKE 'SF-%'");
$sfDashboard = $sfGet('action=dashboard');
$sfList = $sfGet('perPage=1');
foreach ([['pending', 1000, 'Rahim', 'not_collected'], ['confirmed', 2000, 'Rahim', 'not_collected'], ['delivered', 3000, 'Rahim', 'settled_to_merchant'],
          ['cancelled', 4000, 'Rahim', 'not_collected'], ['returned', 5000, 'Rahim', 'not_collected'], ['confirmed', 6000, 'Test Order', 'not_collected']] as $sfI => [$sfStatus, $sfTotal, $sfName, $sfSettled]) {
    $sfDb->prepare("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, subtotal, total, payment, status, settlement_status) VALUES (?, ?, '01712345999', 'x', 'x', ?, ?, 'cod', ?, ?)")
        ->execute(["SF-$sfI", $sfName, $sfTotal, $sfTotal, $sfStatus, $sfSettled]);
    $sfDb->prepare("INSERT INTO order_items (order_id, product_name, quantity, price, cost_price, total) VALUES (?, 'x', 1, ?, ?, ?)")
        ->execute([(int) $sfDb->lastInsertId(), $sfTotal, $sfTotal / 2, $sfTotal]);
}
$sfDashboardNow = $sfGet('action=dashboard');
$sfListNow = $sfGet('perPage=1');
$sfGrew = static fn (string $key): float => (float) $sfDashboardNow[$key] - (float) $sfDashboard[$key];

T::group('http/sales-figures: only confirmed orders are sales');
T::same([5000.0, 2.0], [$sfGrew('revenue'), $sfGrew('confirmedCount')], 'confirmed and delivered count');
T::same([1000.0, 1.0], [$sfGrew('pendingValue'), $sfGrew('pendingCount')], 'the one waiting for a call is shown separately');
T::same([2.0, 5.0], [$sfGrew('closedCount'), $sfGrew('orderCount')], 'cancelled and returned are counted as orders only; a test order nowhere');
$sfToday = end($sfDashboardNow['last7']);
$sfTodayBefore = end($sfDashboard['last7']);
T::same([5000.0, 1000.0], [(float) $sfToday['revenue'] - $sfTodayBefore['revenue'], (float) $sfToday['waiting'] - $sfTodayBefore['waiting']], 'the chart splits today the same way');
T::same(7, count($sfDashboardNow['last7']), 'and always has seven days');
T::same(2500.0, (float) $sfListNow['profit']['grossProfit'] - (float) $sfList['profit']['grossProfit'], 'profit comes from the confirmed ones only');
T::same(2000.0, (float) $sfListNow['summary']['pendingCod'] - (float) $sfList['summary']['pendingCod'], 'COD still to collect: confirmed, and not already received by the shop');

$sfDb->exec("DELETE FROM orders WHERE order_id LIKE 'SF-%'");
