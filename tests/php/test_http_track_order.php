<?php
/**
 * Track Order over HTTP on the local site: an order number plus a phone opens
 * the parcel's progress but no personal details; those need an SMS login with
 * the same phone. Guessing order numbers is stopped per phone, not per visitor.
 */

$toBase = rtrim(getenv('TEST_BASE_URL') ?: 'http://localhost:8090', '/');
try {
    $toDb = new PDO('mysql:host=127.0.0.1;dbname=imegamart_local;charset=utf8mb4', 'root', '', [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
} catch (PDOException $e) {
    $toDb = null;
}
if ($toDb === null || @file_get_contents("$toBase/api/health.php") === false) {
    T::group('http/track-order: SKIPPED (no local site and database)');
    return;
}

/** @return array{code:int, body:mixed, raw:string} */
$toGet = static function (string $phone, string $orderId = '', string $session = '') use ($toBase): array {
    array_map('unlink', glob(sys_get_temp_dir() . '/rate_limits/*.json') ?: []); // the per-visitor limit is not under test
    $ch = curl_init("$toBase/api/track-order.php?" . http_build_query(array_filter(['phone' => $phone, 'order_id' => $orderId])));
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 20,
        CURLOPT_HTTPHEADER => $session === '' ? [] : ["Cookie: im_customer_token=$session"]]);
    $raw = (string) curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    return ['code' => $code, 'body' => json_decode($raw, true), 'raw' => json_encode(json_decode($raw, true), JSON_UNESCAPED_UNICODE)];
};
/** What an SMS login leaves behind. */
$toSession = static function (string $phone) use ($toDb): string {
    $token = bin2hex(random_bytes(32));
    $toDb->prepare('INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?)')->execute(["customer_token_$token", json_encode([
        'token' => $token, 'customerId' => 1, 'phone' => $phone, 'name' => '', 'type' => 'customer', 'expiry' => date('Y-m-d H:i:s', time() + 3600),
    ])]);
    return $token;
};

$toPhone = '0178' . random_int(1000000, 9999999);
$toNumber = '9' . random_int(1000000, 9999999);
$toDb->prepare("INSERT INTO orders (order_id, customer_name, customer_phone, customer_email, district, delivery_area, delivery_zone, address,
        subtotal, delivery, total, payment, payment_phone, payment_txn_id, status)
    VALUES (?, 'রহিম উদ্দিন', ?, 'rahim@example.test', 'গাজীপুর', 'টঙ্গী', 'outside_dhaka', 'বাসা ৭, কলেজ রোড', 1080, 130, 1210, 'bkash', '01955544433', '9FD8A1BC72', 'shipped')")
    ->execute([$toNumber, $toPhone]);
$toDb->prepare("INSERT INTO order_items (order_id, product_id, product_name, quantity, price, total) VALUES (?, NULL, 'Table Ball', 1, 1080, 1080)")
    ->execute([(int) $toDb->lastInsertId()]);
$toPrivate = ['রহিম', 'উদ্দিন', 'rahim@', 'গাজীপুর', 'টঙ্গী', 'কলেজ রোড', '01955544433', '9FD8A1BC72'];
$toLeaks = static fn (array $r): array => array_values(array_filter($toPrivate, static fn (string $s): bool => strpos($r['raw'], $s) !== false));

T::group('http/track-order: an order number and a phone show progress, not the person');
$toPublic = $toGet($toPhone, $toNumber);
T::same([200, 'shipped', false], [$toPublic['code'], $toPublic['body']['order']['status'] ?? null, $toPublic['body']['verified'] ?? null], 'the order opens');
T::same([], $toLeaks($toPublic), 'without name, e-mail, address, district or payment details');
T::same(['র••• উ•••', '•••433', '•••BC72'], [$toPublic['body']['order']['customerName'], $toPublic['body']['order']['paymentPhone'], $toPublic['body']['order']['paymentTxnId']], 'only enough for the customer to recognise it');
T::same([1210.0, 'Table Ball'], [(float) $toPublic['body']['order']['total'], $toPublic['body']['order']['items'][0]['product_name']], 'total and items stay');

T::group('http/track-order: the owner of the phone sees everything after an SMS login');
$toOwner = $toSession($toPhone);
$toFull = $toGet($toPhone, $toNumber, $toOwner);
T::same([true, 'রহিম উদ্দিন', 'বাসা ৭, কলেজ রোড'], [$toFull['body']['verified'], $toFull['body']['order']['customerName'], $toFull['body']['order']['address']], 'in full');
T::same([], $toLeaks($toGet($toPhone, $toNumber, $toSession('01811111111'))), 'someone signed in with another phone does not');
T::same([], $toLeaks($toGet($toPhone, $toNumber, str_repeat('a', 64))), 'nor does a made-up session');

T::group('http/track-order: guessing order numbers is stopped per phone');
$toCodes = [];
for ($toI = 0; $toI < 10; $toI++) {
    $toCodes[] = $toGet($toPhone, (string) (1000 + $toI))['code'];
}
T::same(array_fill(0, 10, 404), $toCodes, 'ten wrong numbers get "not found"');
T::same(429, $toGet($toPhone, $toNumber)['code'], 'after that even the right number waits an hour');
T::same(200, $toGet($toPhone, $toNumber, $toOwner)['code'], 'the signed-in owner is not locked out');
$toOther = '0178' . random_int(1000000, 9999999);
T::same(404, $toGet($toOther, $toNumber)['code'], 'other phones are not affected');

$toDb->prepare('DELETE FROM orders WHERE order_id = ?')->execute([$toNumber]);
$toDb->exec("DELETE FROM order_guard_attempts WHERE scope = 'track'");
