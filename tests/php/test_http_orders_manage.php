<?php
/**
 * The admin order list over HTTP against the local site: server-side
 * pagination reaches every order exactly once (no newest-50 cap), status tab
 * counts cover the whole matching set, and the CSV export reconciles with the
 * summary for the same filter. Local only.
 */

$omBase = rtrim(getenv('TEST_BASE_URL') ?: 'http://localhost:8090', '/');

/** @return array{code:int, body:mixed, raw:string, headers:string} */
$omReq = static function (string $method, string $url, string $cookie = '', ?array $json = null): array {
    $ch = curl_init($url);
    $headers = $cookie !== '' ? ["Cookie: $cookie"] : [];
    if ($json !== null) {
        $headers[] = 'Content-Type: application/json';
    }
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true,
        CURLOPT_TIMEOUT => 30, CURLOPT_HTTPHEADER => $headers,
    ]);
    if ($json !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($json));
    }
    $raw = (string) curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $size = (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    curl_close($ch);
    $body = substr($raw, $size);
    return ['code' => $code, 'body' => json_decode($body, true), 'raw' => $body, 'headers' => substr($raw, 0, $size)];
};

$omCookie = testAdminLogin($omBase)['cookie'];
if ($omCookie === '') {
    T::group('http/orders-manage: SKIPPED (no local site and database)');
    return;
}
$list = static function (array $q) use ($omReq, $omBase, $omCookie): array {
    $r = $omReq('GET', "$omBase/api/admin/orders-manage.php?" . http_build_query($q + ['action' => 'list']), $omCookie);
    return is_array($r['body']['data'] ?? null) ? $r['body']['data'] : [];
};

T::group('http/orders-manage: pagination reaches every order, not just the newest 50');
// A shop with few orders is given enough for three pages; they are removed again at the end.
$omDb = new PDO('mysql:host=127.0.0.1;dbname=imegamart_local;charset=utf8mb4', 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$omFill = $omDb->prepare("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, subtotal, delivery, total, payment, status, created_at)
    VALUES (?, 'Page Filler', '01712845698', 'ঢাকা', 'House 1', 300, 60, 360, 'cod', ?, '2026-01-01 10:00:00')");
$omItem = $omDb->prepare("INSERT INTO order_items (order_id, product_id, product_name, quantity, price, total) VALUES (?, 102, 'Page Filler', 1, 300, 300)");
for ($i = (int) ($list([])['total'] ?? 0); $i <= 55; $i++) {
    $omFill->execute(["OMFILL$i", ['pending', 'confirmed', 'delivered', 'cancelled'][$i % 4]]);
    $omItem->execute([$omDb->lastInsertId()]);
}
$first = $list(['perPage' => 25]);
$total = (int) ($first['total'] ?? 0);
T::same(true, $total > 50, "the local site has more than 50 orders ($total)");
$seen = [];
for ($page = 1; $page <= (int) $first['totalPages']; $page++) {
    foreach ($list(['perPage' => 25, 'page' => $page])['rows'] ?? [] as $r) {
        $seen[] = $r['orderId'];
    }
}
T::same($total, count($seen), 'walking every page returns exactly the total');
T::same($total, count(array_unique($seen)), 'with no order on two pages (stable sort)');
$oldest = end($seen);
$found = $list(['search' => $oldest])['rows'] ?? [];
T::same($oldest, $found[0]['orderId'] ?? null, "the oldest order ($oldest) is reachable by search");
$oldestFirst = $list(['sort' => 'created_at', 'dir' => 'asc', 'perPage' => 1])['rows'][0]['orderId'] ?? null;
T::same($oldest, $oldestFirst, 'and is the first row when sorted oldest-first');

T::group('http/orders-manage: status tabs count the whole matching set, independent of the status filter');
$all = $list([]);
T::same($total, (int) ($all['statusCounts']['all'] ?? -1), 'the "all" tab equals the unfiltered total');
$pending = $list(['status' => 'pending']);
T::same($all['statusCounts'], $pending['statusCounts'], 'selecting a status does not change the tab counts');
T::same((int) ($all['statusCounts']['pending'] ?? 0), (int) $pending['summary']['orderCount'], 'the pending tab count equals the pending result total');
$sumOfTabs = array_sum(array_diff_key($all['statusCounts'], ['all' => 1]));
T::same($total, $sumOfTabs, 'the per-status counts add up to the total');

T::group('http/orders-manage: the CSV export reconciles with the summary for the same filter');
foreach ([['status' => 'pending'], ['paymentMethod' => 'cod'], []] as $csvFilter) {
    $summary = $list($csvFilter)['summary'] ?? [];
    $csv = $omReq('GET', "$omBase/api/admin/orders-manage.php?" . http_build_query($csvFilter + ['action' => 'export']), $omCookie);
    $fh = fopen('php://memory', 'w+b');
    fwrite($fh, (string) preg_replace('/^\xEF\xBB\xBF/', '', $csv['raw']));
    rewind($fh);
    $header = fgetcsv($fh, 0, ',', '"', '');
    $rows = 0;
    $money = 0.0;
    $totalCol = is_array($header) ? array_search('Total (BDT)', $header, true) : false;
    while (($r = fgetcsv($fh, 0, ',', '"', '')) !== false) {
        $rows++;
        $money += $totalCol !== false ? (float) $r[$totalCol] : 0;
    }
    fclose($fh);
    $label = $csvFilter === [] ? 'no filter' : http_build_query($csvFilter);
    T::same((int) ($summary['orderCount'] ?? -1), $rows, "$label: CSV rows equal the summary count");
    T::same(round((float) ($summary['placedValue'] ?? -1), 2), round($money, 2), "$label: CSV totals equal the summary value");
}

T::group('http/orders-manage: one order in full, with its allowed next steps');
$anyId = $all['rows'][0]['orderId'] ?? '';
$detail = $omReq('GET', "$omBase/api/admin/orders-manage.php?action=detail&orderId=" . urlencode($anyId), $omCookie)['body']['data'] ?? [];
T::same($anyId, $detail['orderId'] ?? null, 'the detail action returns the order');
T::same(true, is_array($detail['items'] ?? null) && count($detail['items']) > 0, 'with its items');
T::same(true, is_array($detail['nextFulfilment'] ?? null), 'and the legal next fulfilment states');
$anon = $omReq('GET', "$omBase/api/admin/orders-manage.php?action=detail&orderId=" . urlencode($anyId));
T::same(true, in_array($anon['code'], [401, 403], true), "an anonymous request is refused (got {$anon['code']})");

$omDb->exec("DELETE i FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.order_id LIKE 'OMFILL%'");
$omDb->exec("DELETE FROM orders WHERE order_id LIKE 'OMFILL%'");
