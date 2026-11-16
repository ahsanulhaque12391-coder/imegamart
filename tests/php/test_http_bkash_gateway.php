<?php
/**
 * The branch's order-first bKash flow over HTTP, against the local site and a
 * local bKash test double (D:\test\sites\imegamart\mockbkash) — never the real
 * gateway. Order first, a session for exactly that order's total, paid only
 * when the (mock) gateway reports exactly that total; an underpayment is
 * refused, a cancel returns the stock, a replay changes nothing.
 */

$gwBase = rtrim(getenv('TEST_BASE_URL') ?: 'http://localhost:8090', '/');
$gwMockDir = getenv('TEST_MOCK_BKASH_DIR') ?: 'D:/test/sites/imegamart/mockbkash';

/** @return array{code:int, body:mixed, location:string} */
$gwHttp = static function (string $method, string $url, ?array $json = null): array {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true,
        CURLOPT_FOLLOWLOCATION => false, CURLOPT_TIMEOUT => 30,
        CURLOPT_HTTPHEADER => $json !== null ? ['Content-Type: application/json'] : [],
    ]);
    if ($json !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($json));
    }
    $raw = (string) curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $size = (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    curl_close($ch);
    $location = preg_match('/^Location:\s*(\S+)/mi', substr($raw, 0, $size), $m) ? $m[1] : '';
    return ['code' => $code, 'body' => json_decode(substr($raw, $size), true), 'location' => $location];
};

try {
    $gwDb = new PDO('mysql:host=127.0.0.1;dbname=imegamart_local;charset=utf8mb4', 'root', '', [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    testTopUpLocalStock($gwDb);
} catch (PDOException $e) {
    $gwDb = null;
}
$mockUp = $gwHttp('POST', "$gwBase/mockbkash/tokenized/checkout/token/grant", []);
if ($gwDb === null || !is_dir($gwMockDir) || ($mockUp['body']['id_token'] ?? '') === '') {
    T::group('http/bkash-gateway: SKIPPED (needs the local site, its database and the mock bKash test double)');
    return;
}

foreach (glob(sys_get_temp_dir() . '/rate_limits/*.json') ?: [] as $file) {
    @unlink($file);
}
$gwDb->exec('DELETE FROM order_guard_attempts');

// Point the gateway at the test double for this suite only; restore afterwards.
$gwDb->exec("CREATE TABLE IF NOT EXISTS payment_settings (id INT AUTO_INCREMENT PRIMARY KEY, gateway_name VARCHAR(50) UNIQUE NOT NULL,
    credentials TEXT NOT NULL, is_enabled TINYINT(1) DEFAULT 0, is_default TINYINT(1) DEFAULT 0, mode VARCHAR(20) DEFAULT 'live',
    payment_type VARCHAR(20) DEFAULT 'number', created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP)");
$gwSaved = $gwDb->query("SELECT * FROM payment_settings WHERE gateway_name = 'bkash'")->fetch();
$gwDb->prepare("INSERT INTO payment_settings (gateway_name, credentials, is_enabled, mode, payment_type) VALUES ('bkash', ?, 1, 'live', 'merchant')
                ON DUPLICATE KEY UPDATE credentials = VALUES(credentials), is_enabled = 1, mode = 'live', payment_type = 'merchant'")
    ->execute([json_encode(['app_key' => 'mock', 'app_secret' => 'mock', 'username' => 'mock', 'password' => 'mock', 'base_url' => "$gwBase/mockbkash"])]);
$gwDb->exec("DELETE FROM site_settings WHERE setting_key = 'bkash_token'");

$mockPays = static function (string $amount, string $trx, string $invoice) use ($gwMockDir): void {
    file_put_contents("$gwMockDir/state.json", json_encode(['amount' => $amount, 'trxID' => $trx, 'invoice' => $invoice]));
};
$gatewayOrder = static function () use ($gwHttp, $gwBase): array {
    return $gwHttp('POST', "$gwBase/api/orders.php", [
        'customerName' => 'গেটওয়ে টেস্ট', 'customerPhone' => sprintf('0171%07d', random_int(1000000, 9999999)),
        'district' => 'ঢাকা', 'address' => 'পরীক্ষামূলক ঠিকানা', 'payment' => 'bkash', 'paymentMode' => 'gateway',
        'items' => [['productId' => 102, 'quantity' => 1, 'price' => 1]], 'total' => 1,
    ]);
};
$orderRow = static function (string $orderId) use ($gwDb): array {
    $s = $gwDb->prepare('SELECT * FROM orders WHERE order_id = ?');
    $s->execute([$orderId]);
    return $s->fetch() ?: [];
};
$count = static function (string $sql, string $orderId) use ($gwDb): int {
    $s = $gwDb->prepare($sql);
    $s->execute([$orderId]);
    return (int) $s->fetchColumn();
};
$query = static function (string $location): array {
    parse_str((string) parse_url($location, PHP_URL_QUERY), $q);
    return $q;
};

try {
    T::group('http/bkash-gateway: the order comes first, unpaid, with no customer message yet');
    $o = $gatewayOrder();
    T::same(201, $o['code'], 'a gateway order is created');
    $orderId = (string) ($o['body']['orderId'] ?? '');
    T::same(true, ($o['body']['paymentPending'] ?? false) === true, 'and reported as awaiting bKash');
    $row = $orderRow($orderId);
    T::same(['bkash', 'pending', 'pending'], [$row['payment'] ?? '', $row['payment_status'] ?? '', $row['status'] ?? ''], 'stored as an unpaid pending bKash order');
    T::same(0, $count('SELECT COUNT(*) FROM sms_outbox WHERE order_id = ?', $orderId), 'no "order received" SMS before payment');
    T::same(0, $count('SELECT COUNT(*) FROM purchase_events WHERE order_id = ?', $orderId), 'no Purchase event before payment');

    T::group('http/bkash-gateway: bKash is asked for exactly the order total, whatever the browser says');
    $s = $gwHttp('POST', "$gwBase/api/bkash/create.php", ['order_id' => $orderId, 'amount' => 1, 'callback_url' => 'https://evil.example/steal']);
    T::same(200, $s['code'], 'a session is opened');
    $sent = json_decode((string) @file_get_contents("$gwMockDir/last_create.json"), true) ?: [];
    T::same(number_format((float) $row['total'], 2, '.', ''), $sent['amount'] ?? null, 'the gateway was asked for the server total, not ৳1');
    T::same($orderId, $sent['merchantInvoiceNumber'] ?? null, 'with this order as the invoice');
    T::same(false, strpos((string) ($sent['callbackURL'] ?? ''), 'evil.example') !== false, 'and the site\'s own callback, not the browser\'s');
    T::same(true, substr((string) ($sent['callbackURL'] ?? ''), -strlen('/api/bkash/callback.php')) === '/api/bkash/callback.php', 'the callback is the server-built handler');

    T::group('http/bkash-gateway: exactly the total marks the order paid, once');
    $paymentId = (string) ($s['body']['data']['paymentID'] ?? '');
    $trx = 'GW' . strtoupper(bin2hex(random_bytes(4)));
    $mockPays(number_format((float) $row['total'], 2, '.', ''), $trx, $orderId);
    $cb = $gwHttp('GET', "$gwBase/api/bkash/callback.php?paymentID=$paymentId&status=success");
    $q = $query($cb['location']);
    T::same(['success', $orderId], [$q['status'] ?? '', $q['orderId'] ?? ''], 'the customer is sent to the success page for this order');
    T::same(true, ($q['eventId'] ?? '') !== '', 'with the backend Purchase identity to reuse');
    $row = $orderRow($orderId);
    T::same(['paid', 'confirmed', $trx], [$row['payment_status'], $row['status'], $row['payment_txn_id']], 'the order is paid and confirmed with the TrxID');
    T::same(1, $count('SELECT COUNT(*) FROM sms_outbox WHERE order_id = ?', $orderId), 'the customer message is queued now');
    T::same(1, $count('SELECT COUNT(*) FROM purchase_events WHERE order_id = ?', $orderId), 'one Purchase event');
    $gwHttp('GET', "$gwBase/api/bkash/callback.php?paymentID=$paymentId&status=success");
    T::same(1, $count('SELECT COUNT(*) FROM sms_outbox WHERE order_id = ?', $orderId), 'a replayed callback sends nothing twice');

    T::group('http/bkash-gateway: an underpayment never confirms the order');
    $o2 = $gatewayOrder();
    $order2 = (string) ($o2['body']['orderId'] ?? '');
    $s2 = $gwHttp('POST', "$gwBase/api/bkash/create.php", ['order_id' => $order2]);
    $mockPays('1.00', 'GW' . strtoupper(bin2hex(random_bytes(4))), $order2);
    $cb2 = $gwHttp('GET', "$gwBase/api/bkash/callback.php?paymentID=" . ($s2['body']['data']['paymentID'] ?? '') . '&status=success');
    T::same('amount_mismatch', $query($cb2['location'])['error'] ?? '', 'the customer is told the amounts did not match');
    $row2 = $orderRow($order2);
    T::same(['pending', 'pending'], [$row2['payment_status'], $row2['status']], 'the order stays unpaid and unconfirmed');
    T::same(0, $count('SELECT COUNT(*) FROM sms_outbox WHERE order_id = ?', $order2), 'no customer message');
    T::same('amount_mismatch', (string) $gwDb->query("SELECT status FROM payment_transactions WHERE order_id = " . $gwDb->quote($order2) . " ORDER BY id DESC LIMIT 1")->fetchColumn(), 'the session is flagged for review');

    T::group('http/bkash-gateway: a cancelled payment cancels the unpaid order and returns its stock');
    $stockBefore = (int) $gwDb->query('SELECT stock FROM products WHERE id = 102')->fetchColumn();
    $o3 = $gatewayOrder();
    $order3 = (string) ($o3['body']['orderId'] ?? '');
    T::same($stockBefore - 1, (int) $gwDb->query('SELECT stock FROM products WHERE id = 102')->fetchColumn(), 'the order reserved one unit');
    $s3 = $gwHttp('POST', "$gwBase/api/bkash/create.php", ['order_id' => $order3]);
    // The order used a coupon: its use must come back with the stock.
    $gwDb->exec("INSERT INTO coupons (code, type, value, used_count) VALUES ('GWBACK', 'fixed', 10, 1) ON DUPLICATE KEY UPDATE used_count = 1");
    $gwDb->exec("UPDATE orders SET coupon_code = 'GWBACK', discount = 10 WHERE order_id = " . $gwDb->quote($order3));
    $cb3 = $gwHttp('GET', "$gwBase/api/bkash/callback.php?paymentID=" . ($s3['body']['data']['paymentID'] ?? '') . '&status=cancel');
    T::same('cancel', $query($cb3['location'])['status'] ?? '', 'the customer sees the cancelled page');
    T::same('cancelled', $orderRow($order3)['status'] ?? '', 'the unpaid order is cancelled');
    T::same($stockBefore, (int) $gwDb->query('SELECT stock FROM products WHERE id = 102')->fetchColumn(), 'and its stock is back');
    T::same(0, (int) $gwDb->query("SELECT used_count FROM coupons WHERE code = 'GWBACK'")->fetchColumn(), 'and its coupon use is back');
    $gwDb->exec("DELETE FROM coupons WHERE code = 'GWBACK'");
    $again = $gwHttp('POST', "$gwBase/api/bkash/create.php", ['order_id' => $order3]);
    T::same('closed', $again['body']['code'] ?? '', 'a cancelled order cannot be paid afterwards');
} finally {
    if ($gwSaved) {
        $gwDb->prepare('UPDATE payment_settings SET credentials = ?, is_enabled = ?, mode = ?, payment_type = ? WHERE gateway_name = ?')
            ->execute([$gwSaved['credentials'], $gwSaved['is_enabled'], $gwSaved['mode'], $gwSaved['payment_type'], 'bkash']);
    } else {
        $gwDb->exec("DELETE FROM payment_settings WHERE gateway_name = 'bkash'");
    }
    $gwDb->exec("DELETE FROM site_settings WHERE setting_key = 'bkash_token'");
    @unlink("$gwMockDir/state.json");
}
