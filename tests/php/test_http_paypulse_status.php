<?php
/**
 * The customer-facing payment-status endpoint over HTTP, against the local
 * site. This is the one endpoint a customer hits with an order reference in the
 * URL, so what it must NOT do is the point of the test: an order reference
 * alone must reveal nothing, a wrong phone must be indistinguishable from a
 * wrong reference, and no response may carry anything secret.
 *
 * Read-only: it looks up an order that already exists rather than creating one,
 * so running it changes nothing and sends no notifications.
 */

$ppBase = rtrim(getenv('TEST_BASE_URL') ?: 'http://localhost:8090', '/');

/** @return array{code:int, body:mixed, raw:string, headers:string} */
$ppHttp = static function (string $method, string $url): array {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true,
        CURLOPT_FOLLOWLOCATION => false, CURLOPT_TIMEOUT => 30,
    ]);
    $raw = (string) curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $size = (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    curl_close($ch);
    $body = substr($raw, $size);
    return ['code' => $code, 'body' => json_decode($body, true), 'raw' => $body, 'headers' => substr($raw, 0, $size)];
};

try {
    $ppDb = new PDO('mysql:host=127.0.0.1;dbname=imegamart_local;charset=utf8mb4', 'root', '', [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
} catch (PDOException $e) {
    $ppDb = null;
}

// An order with a phone that passes the endpoint's own BD-mobile check, so a
// 400 can never be mistaken for a 404.
$ppOrder = null;
if ($ppDb !== null) {
    $ppOrder = $ppDb->query(
        "SELECT order_id, customer_phone, total FROM orders
          WHERE customer_phone REGEXP '^01[3-9][0-9]{8}$' ORDER BY id DESC LIMIT 1"
    )->fetch() ?: null;
}

// A parameterless GET on a deployed endpoint is its own 400 with a JSON body.
// Anything else — no server, or a site copy built before this endpoint existed,
// which answers the web server's own 404 — means there is nothing to test here.
$ppProbe = $ppHttp('GET', "$ppBase/api/paypulse/status.php");
$ppDeployed = $ppProbe['code'] === 400 && is_array($ppProbe['body']);
if ($ppOrder === null || !$ppDeployed) {
    T::group('http/paypulse-status: SKIPPED (needs a local site with this endpoint deployed, and its database)');
    return;
}

$ppUrl = static function (string $order, string $phone) use ($ppBase): string {
    return "$ppBase/api/paypulse/status.php?" . http_build_query(['order' => $order, 'phone' => $phone]);
};

$realOrder = (string) $ppOrder['order_id'];
$realPhone = (string) $ppOrder['customer_phone'];
// A number that is structurally valid but is not this order's.
$otherPhone = $realPhone[0] . $realPhone[1] . ($realPhone[2] === '9' ? '8' : '9') . substr($realPhone, 3);

T::group('paypulse/status: an order reference alone opens nothing');

$ok = $ppHttp('GET', $ppUrl($realOrder, $realPhone));
T::same(200, $ok['code'], 'the right reference with the right phone is readable');
T::same(true, ($ok['body']['success'] ?? null) === true, 'and reports success');
T::same($realOrder, (string) ($ok['body']['orderId'] ?? ''), 'for that order');

$wrongPhone = $ppHttp('GET', $ppUrl($realOrder, $otherPhone));
T::same(404, $wrongPhone['code'], 'the same reference with a different phone is not found');

$noSuchOrder = $ppHttp('GET', $ppUrl('IMM-NOT-A-REAL-ORDER', $realPhone));
T::same(404, $noSuchOrder['code'], 'an unknown reference with a real phone is not found');

// The whole anti-enumeration property: the two 404s must be the same answer,
// or the difference tells an attacker which references exist.
T::same(
    $noSuchOrder['raw'],
    $wrongPhone['raw'],
    'a wrong phone and a wrong reference are indistinguishable'
);

// The IDOR the brief names explicitly: walking ?order= up and down.
$digits = preg_replace('/\d+$/', '', $realOrder);
$enumerated = 0;
foreach (['1', '2', '3', '100', '101'] as $guess) {
    $r = $ppHttp('GET', $ppUrl($digits . $guess, $otherPhone));
    if ($r['code'] === 200) {
        $enumerated++;
    }
}
T::same(0, $enumerated, 'guessing at references with an unrelated phone reads no order');

T::group('paypulse/status: input and method rules');
T::same(400, $ppHttp('GET', $ppUrl($realOrder, '12345'))['code'], 'a malformed phone is rejected');
T::same(400, $ppHttp('GET', $ppUrl($realOrder, ''))['code'], 'a missing phone is rejected');
T::same(400, $ppHttp('GET', $ppUrl('', $realPhone))['code'], 'a missing reference is rejected');
T::same(405, $ppHttp('POST', $ppUrl($realOrder, $realPhone))['code'], 'only GET is allowed');

T::group('paypulse/status: the response carries nothing it should not');
$allowed = ['success', 'orderId', 'orderStatus', 'paymentStatus', 'verificationMethod', 'paymentMethod', 'total', 'state'];
$extra = array_diff(array_keys(is_array($ok['body']) ? $ok['body'] : []), $allowed);
T::same([], array_values($extra), 'no field beyond the documented allowlist');

// Nothing resembling a key, a secret, a customer's address or an internal id.
$body = strtolower($ok['raw']);
foreach (['pp_sk_', 'pp_pk_', 'whsec_', 'secret', 'token', 'password', 'checkouturl', 'sessionid', 'authorization'] as $needle) {
    T::same(false, str_contains($body, $needle), "the response never contains \"$needle\"");
}
T::same(false, str_contains($ok['raw'], $realPhone), 'and does not echo the phone back');

// Caching a payment state would show a stale answer to the next visitor.
T::same(
    true,
    (bool) preg_match('/^Cache-Control:.*no-store/mi', $ok['headers']),
    'the payment state is never cached'
);
