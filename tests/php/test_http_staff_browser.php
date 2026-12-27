<?php
/**
 * An admin's sign-in marks the browser as the shop's own, over HTTP on the local site: the relays
 * then forward nothing from it, and an order placed in it keeps none of its ad ids.
 */

$sfBase = rtrim(getenv('TEST_BASE_URL') ?: 'http://localhost:8090', '/');
$sfSession = testAdminLogin($sfBase, 'owner@example.test')['cookie'];
try {
    $sfDb = new PDO('mysql:host=127.0.0.1;dbname=imegamart_local;charset=utf8mb4', 'root', '', [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    testTopUpLocalStock($sfDb);
} catch (PDOException $e) {
    $sfDb = null;
}
if ($sfDb === null || $sfSession === '') {
    T::group('http/staff-browser: SKIPPED (no local site and admin)');
    return;
}
/** @return array{code:int, body:mixed, mark:?string, set:string[]} mark: the _imm_staff cookie the answer sets; set: every cookie it sets, with its domain */
$sfPost = static function (string $path, array $json, string $cookies = '', string $agent = '', string $host = '') use ($sfBase): array {
    array_map('unlink', glob(sys_get_temp_dir() . '/rate_limits/*.json') ?: []);
    $ch = curl_init($sfBase . $path);
    curl_setopt_array($ch, [
        CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30, CURLOPT_HEADER => true,
        CURLOPT_HTTPHEADER => array_merge(['Content-Type: application/json', "Cookie: $cookies"], $host !== '' ? ["Host: $host"] : []), CURLOPT_USERAGENT => $agent, CURLOPT_POSTFIELDS => json_encode($json),
    ]);
    $raw = (string) curl_exec($ch);
    $head = substr($raw, 0, (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE));
    $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    preg_match_all('/^Set-Cookie:\s*([^=]+)=([^;]*);[^\r\n]*?path=\/(?:; domain=([^;\s]+))?/mi', $head, $all, PREG_SET_ORDER);
    return ['code' => $code, 'set' => array_map(static fn (array $c): string => trim("$c[1]=$c[2] " . ($c[3] ?? '')), $all), 'body' => json_decode(substr($raw, strlen($head)), true),
        'mark' => preg_match('/^Set-Cookie:\s*_imm_staff=(\d+); expires=[^;]+; Max-Age=31536000; path=\/;(?!.*httponly)/mi', $head, $m) ? $m[1] : null];
};

T::group('http/staff-browser: the mark');
T::same('1', $sfPost('/api/auth.php', ['action' => 'verify'], $sfSession)['mark'], 'a signed-in browser is marked for a year, readable by the page');
T::same('1', $sfPost('/api/auth.php', ['action' => 'verify'], $sfSession)['mark'], 'also when the answer comes from the cache');
$sfLater = (string) (time() + 3600);
T::same($sfLater, $sfPost('/api/auth.php', ['action' => 'verify'], "$sfSession; _imm_staff=$sfLater")['mark'], 'a browser an admin is testing with stays counted');
T::same('1', $sfPost('/api/auth.php', ['action' => 'verify'], "$sfSession; _imm_staff=" . (time() - 5))['mark'], 'until its time is up');
T::same(null, $sfPost('/api/auth.php', ['action' => 'verify'], 'im_admin_token=' . str_repeat('0', 64))['mark'], 'nobody else is marked');
T::same(null, $sfPost('/api/auth.php', ['action' => 'login', 'email' => 'owner@example.test', 'password' => 'wrong'])['mark'], 'nor is a failed sign-in');

T::group('http/staff-browser: signed in on one address, left out on all');
$sfOn = static fn (string $path, array $json, string $cookies, string $host): array => $sfPost($path, $json, $cookies, '', $host)['set'];
T::same(['_imm_staff=deleted', '_imm_staff=1 .immbd.com'], $sfOn('/api/auth.php', ['action' => 'verify'], "$sfSession; _imm_staff=1", 'admin.immbd.com'), 'the mark is for the whole domain, and the older copy of this address alone goes');
$sfIds = ['_imm_uid=cust.1234567890ab', '_fbc=deleted', '_fbc=fb.1.1.click .immbd.com', '_fbp=deleted', '_fbp=fb.1.1.2 .immbd.com'];
T::same($sfIds, $sfOn('/api/track/identity.php', [], '_imm_uid=cust.1234567890ab; _fbc=fb.1.1.click; _fbp=fb.1.1.2', 'immbd.com'), "a customer's ad ids are shared in the same way");
T::same(['_imm_uid=cust.1234567890ab', '_fbp=fb.1.1.2'], $sfOn('/api/track/identity.php', [], '_imm_uid=cust.1234567890ab; _fbp=fb.1.1.2', ''), 'on an IP address there is no domain to share');

T::group('http/staff-browser: the relays');
foreach (['facebook', 'tiktok'] as $sfRelay) {
    $sfSend = static fn (string $cookies): array => $sfPost("/api/track/$sfRelay.php", ['event_name' => 'PageView', 'event_id' => 'evt-staff-http-1'], $cookies)['body'];
    T::same(['success' => true, 'skipped' => 'staff'], $sfSend('_imm_staff=1'), "$sfRelay: nothing is forwarded");
    T::same(false, isset($sfSend('_imm_uid=abc.1234567890ab')['skipped']), "$sfRelay: a customer's event is");
    T::same(false, isset($sfSend("_imm_staff=$sfLater")['skipped']), "$sfRelay: and one from a browser being tested");
    T::same('robot', $sfPost("/api/track/$sfRelay.php", ['event_name' => 'PageView', 'event_id' => 'evt-staff-http-2'], '', 'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) Chrome/143.0.0.0 Mobile Safari/537.36')['body']['skipped'] ?? null, "$sfRelay: and none from a speed test");
}

T::group('http/staff-browser: an order');
$sfOrder = static function (string $cookies) use ($sfPost, $sfDb): array {
    $answer = $sfPost('/api/orders.php', [
        'customerName' => 'Rahima Khatun', 'customerPhone' => sprintf('0171%07d', random_int(1000000, 9999999)), 'district' => 'ঢাকা',
        'address' => 'House 1, Mirpur 10', 'payment' => 'cod', 'items' => [['productId' => 102, 'quantity' => 1]], 'fbclid' => 'IwAR_own_click', 'fbp' => 'fb.1.1.2',
    ], $cookies);
    $row = $sfDb->prepare('SELECT o.order_id, o.fbclid, c.visitor_id, c.fbp FROM orders o LEFT JOIN purchase_context c ON c.order_id = o.order_id WHERE o.order_id = ?');
    $row->execute([$answer['body']['orderId'] ?? '']);
    return $row->fetch() ?: [];
};
$sfTyped = $sfOrder('_imm_uid=shop.1234567890ab; _imm_staff=1');
T::same([true, null, null, null], [isset($sfTyped['order_id']), $sfTyped['fbclid'] ?? null, $sfTyped['visitor_id'] ?? null, $sfTyped['fbp'] ?? null], "typed in by an admin: the order is saved, without the shop's ad click and ids");
$sfOwn = $sfOrder('_imm_uid=cust.1234567890ab');
T::same(['IwAR_own_click', 'cust.1234567890ab', 'fb.1.1.2'], [$sfOwn['fbclid'] ?? null, $sfOwn['visitor_id'] ?? null, $sfOwn['fbp'] ?? null], "a customer's own order keeps them");
