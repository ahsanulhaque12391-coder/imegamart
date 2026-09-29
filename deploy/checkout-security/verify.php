<?php
/**
 * Checkout-security regression check — for a STAGING copy only.
 *
 * Sends the same attacks to a running copy of the site and reports, per case,
 * whether that copy is VULNERABLE or SAFE (or N/A when the path cannot be
 * reached on that copy). Run it against the as-received code to see the
 * problem, and against the patched code to see it closed.
 *
 *   php verify.php --base=http://staging.example --dsn="mysql:host=127.0.0.1;dbname=shop_staging;charset=utf8mb4" \
 *                  --user=... --pass=... [--mock-bkash-dir=/path/to/mockbkash --mock-bkash-url=http://.../mockbkash]
 *
 * It creates test orders and, with --mock-bkash-*, temporarily points the bKash
 * gateway at a local test double (restored afterwards). NEVER run it against
 * production: it places orders and would reconfigure the payment gateway.
 */
if (PHP_SAPI !== 'cli') {
    exit(1);
}
$opt = getopt('', ['base:', 'dsn:', 'user:', 'pass::', 'mock-bkash-dir::', 'mock-bkash-url::']);
foreach (['base', 'dsn', 'user'] as $required) {
    if (empty($opt[$required])) {
        fwrite(STDERR, "missing --$required\n");
        exit(2);
    }
}
$base = rtrim($opt['base'], '/');
$db = new PDO($opt['dsn'], $opt['user'], (string) ($opt['pass'] ?? ''), [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
]);
$mockDir = isset($opt['mock-bkash-dir']) ? rtrim($opt['mock-bkash-dir'], '/\\') : '';
$mockUrl = isset($opt['mock-bkash-url']) ? rtrim($opt['mock-bkash-url'], '/') : '';

/** @return array{code:int, body:mixed, location:string} */
function http(string $method, string $url, ?array $json = null): array
{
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
}

$results = [];
function report(string $case, ?bool $vulnerable, string $detail): void
{
    global $results;
    $results[] = [$case, $vulnerable];
    printf("%-11s %-46s %s\n", $vulnerable === null ? 'N/A' : ($vulnerable ? 'VULNERABLE' : 'SAFE'), $case, $detail);
}

$phone = static function (): string {
    return sprintf('0171%07d', random_int(1000000, 9999999));
};
$order = static function (string $phone, array $items, array $extra = []) use ($base): array {
    return http('POST', "$base/api/orders.php", array_merge([
        'customerName' => 'Verify', 'customerPhone' => $phone, 'district' => 'ঢাকা', 'address' => 'Verify road',
        'payment' => 'cod', 'items' => $items,
    ], $extra));
};
$row = static function (string $orderId) use ($db): array {
    $s = $db->prepare('SELECT o.order_id, o.total, o.status, o.payment, o.payment_txn_id, o.notes, oi.product_name, oi.price, oi.quantity
                         FROM orders o LEFT JOIN order_items oi ON oi.order_id = o.id WHERE o.order_id = ? LIMIT 1');
    $s->execute([$orderId]);
    return $s->fetch() ?: [];
};
$product = $db->query('SELECT id, name, price FROM products WHERE stock > 20 AND price > 0 AND (variants IS NULL OR variants IN ("null", "[]")) ORDER BY id LIMIT 1')->fetch();
if (!$product) {
    fwrite(STDERR, "need a product without options and with stock > 20\n");
    exit(2);
}
$pid = (int) $product['id'];

echo "Checkout-security verification against $base (product #$pid, ৳{$product['price']})\n\n";

// 1. A line without a catalogue product used to be charged the client's price.
$res = $order($phone(), [['productName' => 'iPhone 15 Pro Max', 'price' => 1, 'quantity' => 1]]);
report('price forgery (no productId, ৳1)', $res['code'] === 201, "HTTP {$res['code']}" . (isset($res['body']['total']) ? ", total ৳{$res['body']['total']}" : ''));

// 2. The stored product name used to be whatever the client sent.
$res = $order($phone(), [['productId' => $pid, 'productName' => 'FORGED iPhone 15', 'price' => 1, 'quantity' => 1]]);
$stored = isset($res['body']['orderId']) ? $row($res['body']['orderId']) : [];
report('name forgery on a real product', strpos((string) ($stored['product_name'] ?? ''), 'FORGED') !== false,
    'stored name: ' . ($stored['product_name'] ?? '(no order)') . ', unit price ৳' . ($stored['price'] ?? '?'));

// 3. Quantities were coerced with intval(): 2.5 became 2, -3 became 1.
$res = $order($phone(), [['productId' => $pid, 'quantity' => 2.5]]);
report('fractional quantity (2.5)', $res['code'] === 201, "HTTP {$res['code']}");
$res = $order($phone(), [['productId' => $pid, 'quantity' => -3]]);
report('negative quantity (-3)', $res['code'] === 201, "HTTP {$res['code']}");

if ($mockDir === '' || $mockUrl === '') {
    echo "\n(bKash cases skipped: pass --mock-bkash-dir and --mock-bkash-url)\n";
} else {
    // Point the gateway at the local test double for the duration of the run.
    $db->exec("CREATE TABLE IF NOT EXISTS payment_settings (id INT AUTO_INCREMENT PRIMARY KEY, gateway_name VARCHAR(50) UNIQUE NOT NULL,
        credentials TEXT NOT NULL, is_enabled TINYINT(1) DEFAULT 0, is_default TINYINT(1) DEFAULT 0, mode VARCHAR(20) DEFAULT 'live',
        payment_type VARCHAR(20) DEFAULT 'number', created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP)");
    $saved = $db->query("SELECT * FROM payment_settings WHERE gateway_name = 'bkash'")->fetch();
    $creds = json_encode(['app_key' => 'mock', 'app_secret' => 'mock', 'username' => 'mock', 'password' => 'mock', 'base_url' => $mockUrl]);
    $db->prepare("INSERT INTO payment_settings (gateway_name, credentials, is_enabled, mode, payment_type) VALUES ('bkash', ?, 1, 'live', 'merchant')
                  ON DUPLICATE KEY UPDATE credentials = VALUES(credentials), is_enabled = 1, mode = 'live', payment_type = 'merchant'")->execute([$creds]);
    $db->exec("DELETE FROM site_settings WHERE setting_key IN ('bkash_token', 'bkash_token_data')");
    $mockPay = static function (string $amount, string $trx, string $invoice) use ($mockDir): void {
        file_put_contents("$mockDir/state.json", json_encode(['amount' => $amount, 'trxID' => $trx, 'invoice' => $invoice]));
    };
    /** Open and complete a payment through the public courier/payment.php path. */
    $payViaCourierPath = static function (string $orderId, float $amount, string $trx) use ($base, $mockPay): array {
        $session = http('POST', "$base/api/courier/payment.php", [
            'action' => 'create_payment', 'amount' => $amount, 'order_id' => $orderId,
            'callback_url' => "$base/api/bkash/callback.php", 'customer_phone' => sprintf('0171%07d', random_int(1000000, 9999999)),
        ]);
        $paymentId = (string) ($session['body']['data']['paymentID'] ?? '');
        if ($paymentId === '') {
            return ['ok' => false, 'why' => 'no session: ' . json_encode($session['body'], JSON_UNESCAPED_UNICODE)];
        }
        $mockPay(number_format($amount, 2, '.', ''), $trx, $orderId);
        $exec = http('POST', "$base/api/courier/payment.php", ['action' => 'execute_payment', 'paymentID' => $paymentId]);
        return ['ok' => true, 'why' => "execute HTTP {$exec['code']}"];
    };

    try {
        // 4. The browser-facing /api/bkash/ endpoints: reachable at all on this copy?
        $probe = http('POST', "$base/api/bkash/create.php", ['amount' => 10, 'order_id' => 'VERIFYCB', 'callback_url' => 'https://evil.example/cb']);
        if (isset($probe['body']['id_token'])) {
            report('/api/bkash/create.php opens payments', null, 'no: token.php answers every include with the token (pre-existing defect)');
        } else {
            report('foreign callback_url accepted', !in_array($probe['code'], [400, 422], true),
                "HTTP {$probe['code']}" . (isset($probe['body']['error']) ? ' — ' . $probe['body']['error'] : ''));
        }

        // 5. A ৳1 payment "confirms" whatever existing order id the session named (courier/payment.php path).
        $victim = $order($phone(), [['productId' => $pid, 'quantity' => 1]]);
        $victimId = (string) ($victim['body']['orderId'] ?? '');
        $trx = 'VERIFY' . strtoupper(bin2hex(random_bytes(3)));
        $paid = $payViaCourierPath($victimId, 1.0, $trx);
        $after = $victimId !== '' ? $row($victimId) : [];
        report('৳1 bKash payment confirms another order', $paid['ok'] ? (($after['status'] ?? '') === 'confirmed' && ($after['payment_txn_id'] ?? '') === $trx) : null,
            sprintf('%s; COD order %s (৳%s): now %s/%s, txn %s', $paid['why'], $victimId, $after['total'] ?? '?', $after['payment'] ?? '?', $after['status'] ?? '?', $after['payment_txn_id'] ?? '—'));

        // 6. Pay first with a browser-chosen amount, then submit the order with that TrxID.
        $clientRef = 'IM' . substr((string) microtime(true) * 10000, -8);
        $trx2 = 'VERIFY' . strtoupper(bin2hex(random_bytes(3)));
        $paid2 = $payViaCourierPath($clientRef, 1.0, $trx2);
        $paidOrder = $order($phone(), [['productId' => $pid, 'quantity' => 1]], ['payment' => 'bkash', 'paymentTxnId' => $trx2, 'orderId' => $clientRef]);
        $saved2 = isset($paidOrder['body']['orderId']) ? $row($paidOrder['body']['orderId']) : [];
        $notes = (string) ($saved2['notes'] ?? '');
        $flagged = $notes !== '' && (strpos($notes, 'মেলেনি') !== false || strpos($notes, 'যাচাই হয়নি') !== false || strpos($notes, 'ব্যবহার হয়েছে') !== false);
        report('underpaid bKash order looks paid to staff', $paid2['ok'] ? !$flagged : null,
            sprintf('%s; order total ৳%s, paid ৳1.00 — staff note: %s', $paid2['why'], $saved2['total'] ?? '?', $notes !== '' ? $notes : '(none)'));
    } finally {
        if ($saved) {
            $db->prepare('UPDATE payment_settings SET credentials = ?, is_enabled = ?, mode = ?, payment_type = ? WHERE gateway_name = ?')
                ->execute([$saved['credentials'], $saved['is_enabled'], $saved['mode'], $saved['payment_type'], 'bkash']);
        } else {
            $db->exec("DELETE FROM payment_settings WHERE gateway_name = 'bkash'");
        }
        $db->exec("DELETE FROM site_settings WHERE setting_key IN ('bkash_token', 'bkash_token_data')");
        @unlink("$mockDir/state.json");
    }
}

$vulnerable = count(array_filter($results, static function ($r) { return $r[1] === true; }));
$safe = count(array_filter($results, static function ($r) { return $r[1] === false; }));
printf("\n%d vulnerable, %d safe, %d not applicable\n", $vulnerable, $safe, count($results) - $vulnerable - $safe);
exit($vulnerable === 0 ? 0 : 1);
