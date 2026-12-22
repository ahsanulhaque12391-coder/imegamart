<?php
/**
 * Who may do what in the admin, over HTTP on the local site: a moderator works
 * on orders but cannot delete them or change where the money goes, a new
 * password signs every other device out, and a TxnID used for two orders shows.
 */

$arBase = rtrim(getenv('TEST_BASE_URL') ?: 'http://localhost:8090', '/');
try {
    $arDb = new PDO('mysql:host=127.0.0.1;dbname=imegamart_local;charset=utf8mb4', 'root', '', [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
} catch (PDOException $e) {
    $arDb = null;
}
/** @return array{code:int, body:mixed, cookies:string} */
$arCall = static function (string $method, string $path, string $cookies = '', ?array $json = null) use ($arBase): array {
    array_map('unlink', glob(sys_get_temp_dir() . '/rate_limits/*.json') ?: []);
    $csrf = preg_match('/im_csrf=([^;]+)/', $cookies, $m) ? $m[1] : '';
    $ch = curl_init($arBase . $path);
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30, CURLOPT_HEADER => true,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', "Cookie: $cookies", "X-CSRF-Token: $csrf"],
    ]);
    if ($json !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($json));
    }
    $raw = (string) curl_exec($ch);
    $head = substr($raw, 0, (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE));
    $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    preg_match_all('/^Set-Cookie:\s*((?:im_admin_token|im_csrf)=[^;]+)/mi', $head, $m);
    return ['code' => $code, 'body' => json_decode(substr($raw, strlen($head)), true), 'cookies' => implode('; ', $m[1])];
};
$arLogin = static fn (string $email): string => $arCall('POST', '/api/dev-login.php', '', ['email' => $email])['cookies'];
if ($arDb === null || ($arOwner = $arLogin('owner@example.test')) === '' || ($arMod = $arLogin('mod@example.test')) === '') {
    T::group('http/admin-roles: SKIPPED (no local site with dev-login and database)');
    return;
}
$arOrder = static function (string $txn = '', string $status = 'pending') use ($arDb): string {
    $id = 'ART' . strtoupper(bin2hex(random_bytes(4)));
    $arDb->prepare("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, subtotal, delivery, total, payment, payment_phone, payment_txn_id, status)
        VALUES (?, 'Role Check', '01712845699', 'ঢাকা', 'House 1', 300, 60, 360, ?, ?, ?, ?)")
        ->execute([$id, $txn ? 'bkash' : 'cod', $txn ? '01712845699' : null, $txn ?: null, $status]);
    return $id;
};

T::group('http/admin-roles: what a moderator may not do');
$arMine = $arOrder();
T::same(200, $arCall('GET', "/api/admin/orders-manage.php?action=detail&orderId=$arMine", $arMod)['code'], 'a moderator opens an order');
T::same(403, $arCall('DELETE', "/api/orders.php?id=$arMine", $arMod)['code'], 'but cannot delete it');
T::same(403, $arCall('POST', '/api/courier/payment.php', $arMod, ['action' => 'save_settings', 'gateway_name' => 'bkash', 'payment_number' => '01700000000'])['code'], 'cannot change the payment number');
T::same(403, $arCall('POST', '/api/courier/courier.php', $arMod, ['action' => 'save_settings', 'courier_name' => 'pathao', 'credentials' => []])['code'], 'cannot change the courier account');
T::same(200, $arCall('DELETE', "/api/orders.php?id=$arMine", $arOwner)['code'], 'an admin deletes the order');

T::group('http/admin-roles: a new password signs the other devices out');
$arDb->prepare("UPDATE admin_users SET password_hash = ? WHERE email = 'mod@example.test'")->execute([password_hash('Old-Password-1', PASSWORD_BCRYPT)]);
$arDb->exec("DELETE FROM site_settings WHERE setting_key LIKE 'auth\\_token\\_%' AND setting_value LIKE '%mod@example.test%'");
$arPhone = $arLogin('mod@example.test');
$arPc = $arLogin('mod@example.test');
$arChange = $arCall('POST', '/api/auth.php', $arPc, ['action' => 'change_password', 'currentPassword' => 'Old-Password-1', 'newPassword' => 'New-Password-2']);
T::same([200, 1], [$arChange['code'], $arChange['body']['sessionsEnded'] ?? null], 'the password changes and one other session ends');
$arSees = static fn (string $cookies): int => $arCall('GET', '/api/admin/orders-manage.php?action=list', $cookies)['code'];
T::same([401, 200, 200], [$arSees($arPhone), $arSees($arPc), $arSees($arOwner)], 'the other device is out; this one and the other admin stay in');

T::group('http/admin-roles: one TxnID on two orders');
$arTxn = 'ART' . strtoupper(bin2hex(random_bytes(4)));
[$arFirst, $arSecond, $arOther, $arCod] = [$arOrder($arTxn, 'delivered'), $arOrder(strtolower($arTxn)), $arOrder($arTxn . 'X'), $arOrder()];
$arDetail = static fn (string $id): array => $arCall('GET', "/api/admin/orders-manage.php?action=detail&orderId=$id", $arOwner)['body']['data']['sameTxn'];
T::same([['orderId' => $arFirst, 'fulfilment' => 'delivered']], $arDetail($arSecond), 'the new order names the delivered one, whatever the letter case');
T::same([$arSecond], array_column($arDetail($arFirst), 'orderId'), 'and the other way round');
T::same([[], []], [$arDetail($arOther), $arDetail($arCod)], 'another TxnID and a COD order show nothing');
$arRows = array_column($arCall('GET', '/api/admin/orders-manage.php?action=list&perPage=100&search=01712845699', $arOwner)['body']['data']['rows'], 'sameTxn', 'orderId');
T::same([$arFirst, []], [$arRows[$arSecond][0]['orderId'] ?? null, $arRows[$arCod] ?? null], 'the order list shows it too');

$arDb->exec("DELETE FROM orders WHERE order_id LIKE 'ART%'");
