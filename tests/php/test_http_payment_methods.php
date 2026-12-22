<?php
/**
 * Payment-method availability over HTTP against the LOCAL site: the server
 * refuses what the checkout shows as unavailable, upay works end to end as a
 * manual Send Money wallet, and a submitted TxnID never marks an order paid.
 * Local rows are changed only for the duration and restored.
 */

$pmBase = rtrim(getenv('TEST_BASE_URL') ?: 'http://localhost:8090', '/');
if (!preg_match('#^https?://(localhost|127\.0\.0\.1)(:\d+)?$#', $pmBase)) {
    T::group('http/payment-methods: SKIPPED (local site only)');
    return;
}
try {
    $pmDb = new PDO('mysql:host=127.0.0.1;dbname=imegamart_local;charset=utf8mb4', 'root', '', [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    testTopUpLocalStock($pmDb);
} catch (PDOException $e) {
    T::group('http/payment-methods: SKIPPED (local database unavailable)');
    return;
}
foreach (glob(sys_get_temp_dir() . '/rate_limits/*.json') ?: [] as $rateFile) {
    @unlink($rateFile);
}
$pmDb->exec('DELETE FROM order_guard_attempts');

$pmPost = static function (array $payload) use ($pmBase): array {
    $ch = curl_init($pmBase . '/api/orders.php');
    curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => json_encode($payload), CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json'], CURLOPT_TIMEOUT => 20]);
    $raw = (string) curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return ['code' => $code, 'body' => json_decode($raw, true)];
};
$pmOrder = static fn (string $payment, array $extra = []): array => array_merge([
    'customerName' => 'পেমেন্ট টেস্ট', 'customerPhone' => sprintf('0171%07d', random_int(1000000, 9999999)),
    'district' => 'ঢাকা', 'address' => 'পরীক্ষামূলক ঠিকানা', 'payment' => $payment,
    'items' => [['productId' => 102, 'quantity' => 1]],
], $extra);
$pmEvidence = ['paymentPhone' => '01812345678', 'paymentTxnId' => '9FD8A1BC72'];
$pmCount = static function (string $phone) use ($pmDb): int {
    $s = $pmDb->prepare('SELECT COUNT(*) FROM orders WHERE customer_phone = ?');
    $s->execute([$phone]);
    return (int) $s->fetchColumn();
};

// Save what we touch, restore it at the end.
$pmBrandingRow = $pmDb->query("SELECT setting_value FROM site_settings WHERE setting_key = 'site_branding'")->fetchColumn();
$pmRows = [];
foreach (['nagad', 'upay', 'rocket'] as $m) {
    $s = $pmDb->prepare('SELECT * FROM payment_settings WHERE gateway_name = ?');
    $s->execute([$m]);
    $pmRows[$m] = $s->fetch() ?: null;
}
$pmSetBranding = static function (array $patch) use ($pmDb, $pmBrandingRow): void {
    $b = json_decode((string) $pmBrandingRow, true) ?: [];
    $b['payment'] = array_merge($b['payment'] ?? [], $patch);
    $pmDb->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES ('site_branding', ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)")
        ->execute([json_encode($b, JSON_UNESCAPED_UNICODE)]);
};
$pmSetRow = static function (string $m, int $enabled) use ($pmDb): void {
    $pmDb->prepare("INSERT INTO payment_settings (gateway_name, credentials, is_enabled, mode, payment_type) VALUES (?, '{}', ?, 'live', 'number')
                    ON DUPLICATE KEY UPDATE is_enabled = VALUES(is_enabled), payment_type = 'number'")->execute([$m, $enabled]);
};

try {
    T::group('http/payment-methods: the server refuses what the checkout shows as unavailable');
    $pmSetBranding(['upayNumber' => '']);
    $pmSetRow('upay', 1);
    $req = $pmOrder('upay', $pmEvidence);
    $res = $pmPost($req);
    T::same([422, 'payment_unavailable'], [$res['code'], $res['body']['code'] ?? ''], 'upay without a receiving number is refused');
    T::same(0, $pmCount($req['customerPhone']), '…and no order is written');

    $pmSetBranding(['nagadNumber' => '01700000009']);
    $pmSetRow('nagad', 0);
    $req = $pmOrder('nagad', $pmEvidence);
    $res = $pmPost($req);
    T::same([422, 'payment_unavailable'], [$res['code'], $res['body']['code'] ?? ''], 'a switched-off wallet is refused even with a number and TxnID');
    T::same(0, $pmCount($req['customerPhone']), '…and no order is written');

    T::group('http/payment-methods: upay works as a manual Send Money wallet');
    $pmSetBranding(['upayNumber' => '01812345670']);
    $req = $pmOrder('upay', $pmEvidence);
    $res = $pmPost($req);
    T::same(201, $res['code'], 'upay with a receiving number, sender number and TxnID is accepted');
    $row = $pmDb->prepare('SELECT payment, payment_txn_id, payment_status, status FROM orders WHERE order_id = ?');
    $row->execute([(string) ($res['body']['orderId'] ?? '')]);
    $order = $row->fetch() ?: [];
    T::same(['upay', '9FD8A1BC72'], [$order['payment'] ?? null, $order['payment_txn_id'] ?? null], 'the order records upay and its TxnID');
    T::ok(($order['payment_status'] ?? 'pending') !== 'paid' && ($order['status'] ?? '') === 'pending', 'a submitted TxnID does not mark the order paid');
    T::same(false, $res['body']['purchaseEligible'] ?? true, 'an unverified wallet order is not a Purchase');
    $missing = $pmPost($pmOrder('upay'));
    T::same(400, $missing['code'], 'upay without send-money evidence is refused like the other wallets');

    T::group('http/payment-methods: COD is unaffected');
    T::same(201, $pmPost($pmOrder('cod'))['code'], 'a COD order still goes through');
} finally {
    if ($pmBrandingRow === false) {
        $pmDb->exec("DELETE FROM site_settings WHERE setting_key = 'site_branding'");
    } else {
        $pmDb->prepare("UPDATE site_settings SET setting_value = ? WHERE setting_key = 'site_branding'")->execute([$pmBrandingRow]);
    }
    foreach ($pmRows as $m => $saved) {
        if ($saved === null) {
            $pmDb->prepare('DELETE FROM payment_settings WHERE gateway_name = ?')->execute([$m]);
        } else {
            $pmDb->prepare('UPDATE payment_settings SET is_enabled = ?, payment_type = ? WHERE gateway_name = ?')
                ->execute([$saved['is_enabled'], $saved['payment_type'], $m]);
        }
    }
}
