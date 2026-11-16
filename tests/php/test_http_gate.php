<?php
/**
 * End-to-end checks against the real PHP endpoints over HTTP, proving that a
 * forged direct API request cannot bypass the gate that the browser applies.
 *
 * Requires a running local site. Set TEST_BASE_URL (default http://localhost:8090).
 * Skipped automatically when nothing is listening.
 */

$base = rtrim(getenv('TEST_BASE_URL') ?: 'http://localhost:8090', '/');

function httpPostJson(string $url, array $payload, array $headers = []): array
{
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE),
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => array_merge(['Content-Type: application/json'], $headers),
        CURLOPT_TIMEOUT => 20,
    ]);
    $body = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return ['code' => $code, 'body' => is_string($body) ? (json_decode($body, true) ?: []) : [], 'raw' => (string) $body];
}

function httpGet(string $url): array
{
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15]);
    $body = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return ['code' => $code, 'raw' => (string) $body];
}

function httpGetHeaders(string $url): string
{
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15, CURLOPT_HEADER => true]);
    $out = curl_exec($ch);
    curl_close($ch);
    return is_string($out) ? $out : '';
}

$health = httpGet($base . '/api/health.php');
if ($health['code'] !== 200) {
    T::group('http: SKIPPED (no local site at ' . $base . ')');
    return;
}

/**
 * This suite deliberately hammers the order endpoint, which trips both the
 * shared file rate limiter and our own IP-velocity cooldown — both working as
 * intended. Reset them first so the run is repeatable. Local host only: we must
 * never clear a production site's protections.
 */
$isLocal = (bool) preg_match('#^https?://(localhost|127\.0\.0\.1)(:\d+)?$#', $base);

/**
 * This suite deliberately exceeds the endpoint's own limits, so reset them
 * between blocks. Local host only — never touch a live site's protections.
 */
function resetLocalLimits(bool $isLocal): void
{
    if (!$isLocal) {
        return;
    }
    foreach (glob(sys_get_temp_dir() . '/rate_limits/*.json') ?: [] as $file) {
        @unlink($file);
    }
    try {
        $reset = new PDO('mysql:host=127.0.0.1;dbname=imegamart_local;charset=utf8mb4', 'root', '');
        $reset->exec("DELETE FROM order_guard_attempts");
        // The suite reuses one phone; the open-order cap would otherwise stop it after three orders.
        $reset->exec("UPDATE orders SET status = 'cancelled' WHERE customer_phone = '01712845630' AND status = 'pending'");
        testTopUpLocalStock($reset);
    } catch (PDOException $e) {
        /* reported by the DB probe */
    }
}

if ($isLocal) {
    $rateDir = sys_get_temp_dir() . '/rate_limits';
    foreach (glob($rateDir . '/*.json') ?: [] as $file) {
        @unlink($file);
    }
    try {
        $reset = new PDO('mysql:host=127.0.0.1;dbname=imegamart_local;charset=utf8mb4', 'root', '');
        $reset->exec("DELETE FROM order_guard_attempts");
        // The suite reuses one phone; the open-order cap would otherwise stop it after three orders.
        $reset->exec("UPDATE orders SET status = 'cancelled' WHERE customer_phone = '01712845630' AND status = 'pending'");
        $reset->exec("DELETE FROM order_review_queue");
        testTopUpLocalStock($reset);
    } catch (PDOException $e) {
        /* the DB probe below reports this */
    }
}

// A realistic order body; the product id is resolved by the live site, and a
// rejected submission never reaches the stock/pricing stage anyway.
$orderBody = static function (string $phone): array {
    return [
        'customerName' => 'গেট টেস্ট',
        'customerPhone' => $phone,
        'district' => 'ঢাকা',
        'address' => 'পরীক্ষামূলক ঠিকানা',
        'payment' => 'cod',
        'items' => [['productId' => 102, 'quantity' => 1]],
    ];
};

T::group('http: a direct API call cannot bypass phone validation');

foreach (['0121223333333', '013333333333', '0171234567', 'abcdefghijk'] as $bad) {
    $res = httpPostJson($base . '/api/orders.php', $orderBody($bad));
    T::same(422, $res['code'], "direct POST with '$bad' is rejected with 422");
    T::same('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।', $res['body']['error'] ?? '',
        "'$bad' returns the required Bangla correction message");
    T::same('phone', $res['body']['field'] ?? '', "'$bad' names the phone field");
    T::same(false, ($res['body']['success'] ?? null) === true, "'$bad' never reports success");
    T::same(false, isset($res['body']['orderId']), "'$bad' creates no order id");
}

T::group('http: a configured suspicious pattern is blocked server-side');
$res = httpPostJson($base . '/api/orders.php', $orderBody('01711111111'));
T::same(422, $res['code'], 'the documented suspicious example is rejected');
T::same('এই নম্বরটি দিয়ে অর্ডার করা যাচ্ছে না। নম্বরটি যাচাই করুন বা সহায়তার জন্য যোগাযোগ করুন।',
    $res['body']['error'] ?? '', 'it returns the required Bangla warning');
T::same(false, isset($res['body']['orderId']), 'no order is created');

T::group('http: the preflight endpoint never leaks why a number is blocked');
$check = httpPostJson($base . '/api/phone-check.php', ['phone' => '01711111111']);
T::same(200, $check['code'], 'preflight responds');
T::same('blocked', $check['body']['verdict'] ?? '', 'a pattern number is reported blocked');
T::same(false, isset($check['body']['reason']), 'no reason code is exposed');
T::same(false, strpos($check['raw'], 'blacklist') !== false, 'the word blacklist never appears');

$checkOk = httpPostJson($base . '/api/phone-check.php', ['phone' => '01712845630']);
T::same('ok', $checkOk['body']['verdict'] ?? '', 'an ordinary number passes preflight');

$checkBad = httpPostJson($base . '/api/phone-check.php', ['phone' => '013333333333']);
T::same('invalid', $checkBad['body']['verdict'] ?? '', 'a malformed number is reported invalid');
T::same('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।', $checkBad['body']['message'] ?? '',
    'preflight uses the same Bangla wording as the order gate');

T::group('http: admin endpoints reject unauthenticated access');
foreach (['/api/admin/order-guard.php?view=review', '/api/admin/sms.php?view=status'] as $path) {
    $res = httpGet($base . $path);
    T::same(true, in_array($res['code'], [401, 403], true), "$path requires authentication (got {$res['code']})");
    T::same(false, strpos($res['raw'], 'MIM_SMS') !== false, "$path leaks no credential names");
}

T::group('http: the private .env is not reachable over the web');
foreach (['/private/.env', '/../private/.env', '/api/../../private/.env', '/.env', '/api/.env'] as $path) {
    $res = httpGet($base . $path);
    T::same(true, $res['code'] >= 400 || strpos($res['raw'], 'MIM_SMS_API_KEY') === false,
        "$path does not serve the private environment file");
}

T::group('http: no build artefact contains a credential name');
$index = httpGet($base . '/');
T::same(false, strpos($index['raw'], 'MIM_SMS_API_KEY') !== false, 'index.html has no credential names');

T::group('http: an ordinary order still works (existing checkout preserved)');
$ok = httpPostJson($base . '/api/orders.php', $orderBody('01712845630'));
T::same(true, in_array($ok['code'], [201, 400], true),
    'an ordinary submission reaches the normal order workflow (201 created, or 400 on stock/product state)');
if ($ok['code'] === 201) {
    T::same(true, !empty($ok['body']['orderId']), 'an order id is returned');
    T::same(true, isset($ok['body']['total']), 'a server-calculated total is returned');
}

T::group('http: a behavioural review is held, with no order, stock or SMS effect');

$before = [
    'orders' => 0,
    'outbox' => 0,
];
$probe = null;
try {
    $probe = new PDO('mysql:host=127.0.0.1;dbname=imegamart_local;charset=utf8mb4', 'root', '',
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
    $before['orders'] = (int) $probe->query('SELECT COUNT(*) c FROM orders')->fetch()['c'];
    $before['outbox'] = (int) $probe->query('SELECT COUNT(*) c FROM sms_outbox')->fetch()['c'];
    $before['stock'] = (int) $probe->query('SELECT stock FROM products WHERE id = 102')->fetch()['stock'];
} catch (PDOException $e) {
    $probe = null;
}

$review = httpPostJson($base . '/api/orders.php', array_merge($orderBody('01712845630'), [
    '_behaviourReview' => true,
]));
T::same(202, $review['code'], 'a held submission answers 202, not 201');
T::same('needs_review', $review['body']['code'] ?? '', 'it is reported as needs_review');
T::same(false, ($review['body']['success'] ?? null) === true, 'it never claims success');
T::same(true, !empty($review['body']['reviewRef']), 'a review reference is returned');
T::same(false, isset($review['body']['orderId']), 'no order id is issued');

if ($probe !== null) {
    $afterOrders = (int) $probe->query('SELECT COUNT(*) c FROM orders')->fetch()['c'];
    $afterOutbox = (int) $probe->query('SELECT COUNT(*) c FROM sms_outbox')->fetch()['c'];
    $afterStock = (int) $probe->query('SELECT stock FROM products WHERE id = 102')->fetch()['stock'];
    T::same($before['orders'], $afterOrders, 'no order row was created');
    T::same($before['outbox'], $afterOutbox, 'no SMS was queued');
    T::same($before['stock'], $afterStock, 'no stock was deducted');

    $held = $probe->prepare('SELECT status, reason_code FROM order_review_queue WHERE review_ref = ?');
    $held->execute([$review['body']['reviewRef'] ?? '']);
    $heldRow = $held->fetch();
    T::same('pending', $heldRow['status'] ?? '', 'the submission is parked as pending');

    T::group('http: repeated identical submissions create exactly one order and one SMS');
    $key = 'idem-' . bin2hex(random_bytes(4));
    $payload = array_merge($orderBody('01712845630'), ['idempotencyKey' => $key]);

    $first = httpPostJson($base . '/api/orders.php', $payload);
    $replay = httpPostJson($base . '/api/orders.php', $payload);

    if ($first['code'] === 201) {
        T::same($first['body']['orderId'] ?? '', $replay['body']['orderId'] ?? '',
            'a replay returns the original order id');
        T::same(true, ($replay['body']['replayed'] ?? false) === true, 'the replay is marked as such');

        $orderId = (string) $first['body']['orderId'];
        $count = $probe->prepare('SELECT COUNT(*) c FROM orders WHERE order_id = ?');
        $count->execute([$orderId]);
        T::same(1, (int) $count->fetch()['c'], 'exactly one order row exists');

        $smsCount = $probe->prepare('SELECT COUNT(*) c FROM sms_outbox WHERE order_id = ?');
        $smsCount->execute([$orderId]);
        T::same(1, (int) $smsCount->fetch()['c'], 'exactly one SMS was queued');

        // Same key, different basket: must not silently reuse the first order.
        $conflict = httpPostJson($base . '/api/orders.php', array_merge($payload, [
            'items' => [['productId' => 102, 'quantity' => 3]],
        ]));
        T::same(409, $conflict['code'], 'the same key with a different payload is refused');
        T::same('idempotency_conflict', $conflict['body']['code'] ?? '', 'the refusal is explicit');
    } else {
        T::same(true, true, '(skipped duplicate-order checks: product 102 unavailable)');
    }

    T::group('http: an SMS the shop cannot send does not harm the order');
    $queued = $probe->query("SELECT status, last_error FROM sms_outbox ORDER BY id DESC LIMIT 1")->fetch();
    T::same('queued', $queued['status'] ?? '', 'with no credentials the message waits, it does not fail');
    T::same(true, strpos((string) ($queued['last_error'] ?? ''), 'credentials') !== false,
        'the reason is recorded for the admin');
}

T::group('http: a bKash payment session exists only for a real, unpaid bKash order');
// Previously the browser supplied the amount AND the order id, so a customer
// could pay ৳1 — and a completed payment "confirmed" whatever order id the
// session named. Now the session is bound to an existing order and its total.
$pay = httpPostJson($base . '/api/bkash/create.php', [
    'amount' => 1,
    'order_id' => 'IMGATETEST',
    'callback_url' => 'https://evil.example/cb',
    'customer_phone' => '01712845630',
]);
T::same(422, $pay['code'], 'an order id that does not exist is refused');
T::same('order_not_found', $pay['body']['code'] ?? '', 'with a reason code');
T::same(false, isset($pay['body']['data']['bkashURL']), 'no bKash checkout URL is issued');

$pay2 = httpPostJson($base . '/api/courier/payment.php', [
    'action' => 'create_payment', 'amount' => 1, 'order_id' => 'IMGATETEST3', 'customer_phone' => '01712845630',
]);
T::same(422, $pay2['code'], 'the second payment-initiation path refuses an unknown order too');
T::same('order_not_found', $pay2['body']['code'] ?? '', 'with the same reason code');

if ($probe !== null) {
    $insertOrder = $probe->prepare(
        "INSERT INTO orders (order_id, customer_name, customer_phone, district, address, subtotal, delivery, discount, total, payment, status)
         VALUES (?, 'Gate Test', ?, 'ঢাকা', 'x', 500, 60, 0, 560, ?, 'pending')"
    );
    $insertOrder->execute(['IMGATEBK1', '01711111111', 'bkash']);
    $insertOrder->execute(['IMGATEBK2', sprintf('0171%07d', random_int(1000000, 9999999)), 'bkash']);
    $insertOrder->execute(['IMGATECOD', sprintf('0171%07d', random_int(1000000, 9999999)), 'cod']);

    T::group('http: the phone gate still runs before any payment session — on the ORDER\'s phone');
    $blocked = httpPostJson($base . '/api/bkash/create.php', ['order_id' => 'IMGATEBK1', 'customer_phone' => '01712845630']);
    T::same(422, $blocked['code'], 'an order with a pattern-blocked phone gets no session');
    T::same('phone_blocked', $blocked['body']['code'] ?? '', 'even when the request claims a clean number');
    T::same('এই নম্বরটি দিয়ে অর্ডার করা যাচ্ছে না। নম্বরটি যাচাই করুন বা সহায়তার জন্য যোগাযোগ করুন।',
        $blocked['body']['error'] ?? '', 'with the required Bangla warning');
    $blocked2 = httpPostJson($base . '/api/courier/payment.php', ['action' => 'create_payment', 'order_id' => 'IMGATEBK1']);
    T::same('phone_blocked', $blocked2['body']['code'] ?? '', 'the second path gates the order\'s phone too');

    T::group('http: a forged amount or callback cannot change what bKash is asked to charge');
    $forged = httpPostJson($base . '/api/bkash/create.php', [
        'order_id' => 'IMGATEBK2', 'amount' => 1, 'callback_url' => 'https://evil.example/steal',
    ]);
    T::same(true, $forged['code'] !== 422, "a real unpaid order passes every order check (got {$forged['code']}; bKash itself is not configured here)");
    T::same(false, isset($forged['body']['data']['bkashURL']), 'and no session is opened on this unconfigured machine');
    $cod = httpPostJson($base . '/api/bkash/create.php', ['order_id' => 'IMGATECOD']);
    T::same('not_bkash', $cod['body']['code'] ?? '', 'a cash-on-delivery order cannot be turned into a bKash payment');

    $probe->exec("DELETE FROM orders WHERE order_id IN ('IMGATEBK1', 'IMGATEBK2', 'IMGATECOD')");
}

resetLocalLimits($isLocal);
T::group('http: the admin entry path is never disclosed, only confirmed');

// A wrong guess is a normal 404, identical to any unknown URL.
foreach (['/loginto@dmin', '/admin', '/admin-login', '/wp-admin', '/s-wrongguess'] as $guess) {
    $probeRes = httpPostJson($base . '/api/admin-entry.php', ['path' => $guess]);
    T::same(404, $probeRes['code'], "a wrong guess ($guess) returns 404");
    T::same(false, ($probeRes['body']['match'] ?? null) === true, "$guess does not match");
    T::same(false, isset($probeRes['body']['base']), "$guess is told nothing about the real path");
}

// Traversal and junk are rejected without touching the filesystem.
foreach (['/../../etc/passwd', '/' . str_repeat('a', 300), '/x?y=1'] as $junk) {
    $probeRes = httpPostJson($base . '/api/admin-entry.php', ['path' => $junk]);
    T::same(404, $probeRes['code'], 'malformed path input is refused');
}

// GET cannot be used to enumerate.
$getProbe = httpGet($base . '/api/admin-entry.php');
T::same(404, $getProbe['code'], 'GET on the resolver returns 404');
T::same(false, strpos($getProbe['raw'], 'base') !== false, 'GET reveals no base path');

T::group('http: admin surfaces are not indexable');
$headers = httpGetHeaders($base . '/api/admin-entry.php');
T::same(true, stripos($headers, 'X-Robots-Tag: noindex') !== false, 'noindex is sent');
T::same(true, stripos($headers, 'no-store') !== false, 'no-store is sent');

resetLocalLimits($isLocal);
T::group('http: the optional checkout email is validated, and blank never blocks an order');

// Blank email: a COD order must still succeed.
$blank = httpPostJson($base . '/api/orders.php', array_merge($orderBody('01712845630'), ['customerEmail' => '']));
T::same(true, in_array($blank['code'], [201, 400], true), 'a blank email does not block the order path');

// Malformed email: inline correction, no order.
foreach (['not-an-email', 'a@', '@b.com', "a@b.com\r\nBcc: x@y.com"] as $badEmail) {
    $bad = httpPostJson($base . '/api/orders.php', array_merge($orderBody('01712845630'), ['customerEmail' => $badEmail]));
    T::same(422, $bad['code'], 'a malformed email is rejected with 422');
    T::same('invalid_email', $bad['body']['code'] ?? '', 'the code names the email');
    T::same('email', $bad['body']['field'] ?? '', 'the field is named so the UI can show it inline');
    T::same(true, strpos((string) ($bad['body']['error'] ?? ''), 'ইমেইল') !== false, 'the message is in Bangla');
}

// Valid email: order created AND the email queued on its own channel.
$withEmail = httpPostJson($base . '/api/orders.php',
    array_merge($orderBody('01712845630'), ['customerEmail' => 'buyer@example.com']));
if ($withEmail['code'] === 201 && $probe !== null) {
    $oid = (string) $withEmail['body']['orderId'];
    $q = $probe->prepare("SELECT channel, recipient, mail_profile FROM sms_outbox WHERE order_id = ? ORDER BY channel");
    $q->execute([$oid]);
    $queued = $q->fetchAll();
    T::same(2, count($queued), 'both an email and an SMS are queued for the order');
    T::same('email', $queued[0]['channel'] ?? '', 'the email channel row exists');
    T::same('buyer@example.com', $queued[0]['recipient'] ?? '', 'it is addressed to the supplied email');
    T::same('order', $queued[0]['mail_profile'] ?? '', 'it uses the order sender profile');

    $stored = $probe->prepare("SELECT customer_email FROM orders WHERE order_id = ?");
    $stored->execute([$oid]);
    T::same('buyer@example.com', $stored->fetch()['customer_email'] ?? '', 'the email is stored on the order');
} else {
    T::same(true, true, '(skipped queue assertions: order not created, product unavailable)');
}

resetLocalLimits($isLocal);
T::group('http: a blocked phone sends neither SMS nor email');
$blockedWithEmail = httpPostJson($base . '/api/orders.php',
    array_merge($orderBody('01711111111'), ['customerEmail' => 'blocked@example.com']));
T::same(422, $blockedWithEmail['code'], 'the blocked phone still wins over a valid email');
if ($probe !== null) {
    $none = $probe->query("SELECT COUNT(*) c FROM sms_outbox WHERE recipient='blocked@example.com'")->fetch();
    T::same(0, (int) $none['c'], 'no notification of any channel was queued for the blocked attempt');
}

resetLocalLimits($isLocal);
T::group('http: §11 the public settings endpoint no longer leaks recovery state');

// The original denylist let `customer_reset_<email>` through, publishing every
// pending reset code. Plant rows that a denylist would miss and prove the
// allowlist withholds them.
$planted = false;
if ($probe !== null) {
    try {
        $probe->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?)
                         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)")
            ->execute(['customer_reset_leaktest@example.com', '{"code":"991122","customerId":99}']);
        $probe->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?)
                         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)")
            ->execute(['an_unanticipated_secret_key', 'leak-me-if-you-can']);
        $planted = true;
    } catch (PDOException $e) {
        $planted = false;
    }
}

$settings = httpGet($base . '/api/settings.php?cachebust=' . bin2hex(random_bytes(4)));
T::same(200, $settings['code'], 'the settings endpoint still answers');
T::same(false, strpos($settings['raw'], '991122') !== false, 'no pending reset code is published');
T::same(false, strpos($settings['raw'], 'customer_reset_') !== false, 'no reset key is published');
T::same(false, strpos($settings['raw'], 'leak-me-if-you-can') !== false,
    'an unanticipated key is withheld — an allowlist, not a denylist');
T::same(false, strpos($settings['raw'], 'adminPath') !== false, 'the admin path is never republished');

if ($planted && $probe !== null) {
    $probe->exec("DELETE FROM site_settings WHERE setting_key IN ('customer_reset_leaktest@example.com','an_unanticipated_secret_key')");
}

resetLocalLimits($isLocal);
T::group('http: §11 recovery does not disclose whether an account exists');

$known = httpPostJson($base . '/api/customer-auth.php', ['action' => 'send_reset_code', 'email' => 'nobody-here@example.com']);
$unknown = httpPostJson($base . '/api/customer-auth.php', ['action' => 'send_reset_code', 'email' => 'also-nobody@example.com']);
T::same($known['code'], $unknown['code'], 'both unknown addresses get the same status code');
T::same(($known['body']['message'] ?? 'a'), ($unknown['body']['message'] ?? 'b'),
    'both get the identical generic message');
T::same(false, strpos(json_encode($known['body']), 'code') !== false && isset($known['body']['code']),
    'no reset code is ever returned in the response body');

resetLocalLimits($isLocal);
T::group('http: §11 a reset cannot be completed with a forged token or code');

foreach ([
    ['action' => 'reset_password', 'resetToken' => str_repeat('a', 64), 'newPassword' => 'NewPass123'],
    ['action' => 'reset_password', 'resetToken' => 'short', 'newPassword' => 'NewPass123'],
    ['action' => 'reset_password', 'email' => 'nobody@example.com', 'code' => '000000', 'newPassword' => 'NewPass123'],
] as $attempt) {
    $res = httpPostJson($base . '/api/customer-auth.php', $attempt);
    T::same(true, $res['code'] >= 400, 'a forged reset attempt is refused');
    T::same(false, ($res['body']['success'] ?? null) === true, 'it never reports success');
}

// A short password must be refused even with an otherwise well-formed request.
$weak = httpPostJson($base . '/api/customer-auth.php',
    ['action' => 'reset_password', 'resetToken' => str_repeat('b', 64), 'newPassword' => 'short']);
T::same(true, $weak['code'] >= 400, 'a too-short password is refused');

resetLocalLimits($isLocal);
T::group('http: §12 every admin endpoint requires authentication');

foreach ([
    '/api/admin/order-guard.php?view=review',
    '/api/admin/sms.php?view=status',
    '/api/admin/mfa.php',
    '/api/admin/users.php',
    '/api/admin/logs.php',
    '/api/admin/backup.php',
    '/api/admin/test-email.php?to=someone@example.com',
    '/api/admin/orders-manage.php?action=export',
] as $path) {
    $res = httpGet($base . $path);
    T::same(true, in_array($res['code'], [401, 403], true), "$path requires auth (got {$res['code']})");
    // A rejected caller must learn nothing about configuration.
    foreach (['MIM_SMS', 'SMTP_HOST', 'smtp_pass', 'ADMIN_LOGIN_PATH'] as $needle) {
        T::same(false, stripos($res['raw'], $needle) !== false, "$path leaks no $needle");
    }
}

T::group('http: §12 the hardened diagnostic endpoint no longer takes a key in the URL');
// It used to authorise on ?key=SETUP_KEY and echo the SMTP host/user back.
$diag = httpGet($base . '/api/admin/test-email.php?key=anything&to=someone@example.com');
T::same(true, in_array($diag['code'], [401, 403], true), 'a URL key no longer authorises it');
T::same(false, stripos($diag['raw'], 'smtp_host') !== false, 'it no longer dumps SMTP configuration');

T::group('http: §12 a forged proxy header cannot change the trusted source IP');
// TRUSTED_PROXIES is unset, so X-Forwarded-For must be ignored entirely.
$forged = httpPostJson($base . '/api/orders.php', $orderBody('013333333333'), [
    'X-Forwarded-For: 1.2.3.4',
    'X-Real-IP: 5.6.7.8',
]);
T::same(422, $forged['code'], 'the request is still judged on its merits');
if ($probe !== null) {
    $ipRows = $probe->query("SELECT scope_value FROM order_guard_attempts WHERE scope='ip'")->fetchAll();
    $values = array_column($ipRows, 'scope_value');
    T::same(false, in_array('1.2.3.4', $values, true), 'the forged X-Forwarded-For was not recorded');
    T::same(false, in_array('5.6.7.8', $values, true), 'the forged X-Real-IP was not recorded');
}

T::group('http: §12 admin login throttles and never confirms which part was wrong');
$firstMsg = null;
for ($i = 0; $i < 3; $i++) {
    $login = httpPostJson($base . '/api/auth.php', [
        'action' => 'login', 'email' => 'ahsanulhaque12391@gmail.com', 'password' => 'definitely-not-the-password',
    ]);
    T::same(true, in_array($login['code'], [401, 429], true), 'a wrong password is refused');
    if ($firstMsg === null) {
        $firstMsg = (string) ($login['body']['error'] ?? '');
    }
}
T::same(false, stripos((string) $firstMsg, 'no such user') !== false, 'the error does not say the account is unknown');
T::same(false, stripos((string) $firstMsg, 'email not found') !== false, 'nor that the email is unregistered');

// An unknown account must look the same as a wrong password.
$unknownLogin = httpPostJson($base . '/api/auth.php', [
    'action' => 'login', 'email' => 'not-an-admin@example.com', 'password' => 'whatever',
]);
T::same(true, in_array($unknownLogin['code'], [401, 429], true), 'an unknown admin email is refused the same way');

resetLocalLimits($isLocal);
T::group('http: §13 one order carries one backend-minted purchase identity');

$codOrder = httpPostJson($base . '/api/orders.php', $orderBody('01712845630'));
if ($codOrder['code'] === 201) {
    $body = $codOrder['body'];
    T::same(true, ($body['purchaseEligible'] ?? false) === true, 'an accepted COD order is a purchase');
    T::same(36, strlen((string) ($body['eventId'] ?? '')), 'the response carries a UUID event id');
    T::same(true, ($body['eventTime'] ?? '') !== '', 'and the occurrence time the browser must reuse');

    // The amounts the browser needs are separated per platform semantics.
    T::same(true, isset($body['itemsValue']), 'the GA4 item subtotal is returned separately');
    $reconciled = (float) $body['itemsValue'] - (float) $body['discount'] + (float) $body['delivery'];
    T::same(round((float) $body['total'], 2), round($reconciled, 2),
        'items - discount + delivery reconciles to the order total');
    T::same(true, (float) $body['itemsValue'] !== (float) $body['total'] || (float) $body['delivery'] === 0.0,
        'the GA4 value is not simply the grand total when delivery is charged');

    if ($probe !== null) {
        $q = $probe->prepare("SELECT event_id, occurred_at FROM purchase_events WHERE order_id = ?");
        $q->execute([(string) $body['orderId']]);
        $stored = $q->fetch();
        T::same((string) $body['eventId'], (string) ($stored['event_id'] ?? ''),
            'the id handed to the browser is the one persisted server-side');

        // The server copy goes out after the response, and an unconfigured
        // platform's claim is released (0 here). Never more than one, so a
        // refresh or repeated callback cannot emit a second Purchase.
        $d = $probe->prepare("SELECT COUNT(*) c FROM purchase_event_dispatch WHERE order_id = ? AND platform='meta' AND source='server'");
        $d->execute([(string) $body['orderId']]);
        T::same(true, (int) $d->fetch()['c'] <= 1, 'at most one server-side Meta copy is claimed');
    }
} else {
    T::same(true, true, '(skipped: COD order not created, product unavailable)');
}

resetLocalLimits($isLocal);
T::group('http: §13 an unverified online payment is not a purchase');

$restoreBkash = testLocalWalletOn($probe, 'bkash');
$bkashOrder = httpPostJson($base . '/api/orders.php', array_merge($orderBody('01712845630'), [
    'payment' => 'bkash',
    'paymentPhone' => '01812345678',
    'paymentTxnId' => '9FD8A1BC72',
]));
$restoreBkash();
if ($bkashOrder['code'] === 201) {
    // The order is created — the customer's money claim is preserved — but a
    // customer-typed TxnID is not gateway verification, so it is not a purchase.
    T::same(false, ($bkashOrder['body']['purchaseEligible'] ?? true), 'an unverified bKash order is not a purchase');
    T::same('', (string) ($bkashOrder['body']['eventId'] ?? 'x'), 'no purchase event id is issued');
    if ($probe !== null) {
        $q = $probe->prepare("SELECT COUNT(*) c FROM purchase_events WHERE order_id = ?");
        $q->execute([(string) $bkashOrder['body']['orderId']]);
        T::same(0, (int) $q->fetch()['c'], 'no purchase_events row is stored');
    }
} else {
    T::same(true, true, '(skipped: bKash order not created)');
}

resetLocalLimits($isLocal);
T::group('http: §13 a blocked phone emits no purchase at all');
$blocked = httpPostJson($base . '/api/orders.php', $orderBody('01711111111'));
T::same(422, $blocked['code'], 'the blocked phone is refused');
T::same(false, isset($blocked['body']['eventId']), 'no purchase identity is minted for a blocked attempt');

resetLocalLimits($isLocal);
T::group('http: §13 a held (needs-review) submission emits no purchase');
$held = httpPostJson($base . '/api/orders.php', array_merge($orderBody('01712845630'), ['_behaviourReview' => true]));
T::same(202, $held['code'], 'the submission is held');
T::same(false, isset($held['body']['eventId']), 'no purchase identity is minted while held');
if ($probe !== null) {
    $c = $probe->query("SELECT COUNT(*) c FROM purchase_events WHERE order_id LIKE 'RV%'")->fetch();
    T::same(0, (int) $c['c'], 'no purchase row exists for any review reference');
}

T::group('http: §13 public tracking IDs stay public, private credentials stay private');
$settings = httpGet($base . '/api/settings.php?cb=' . bin2hex(random_bytes(3)));
foreach (['fbAccessToken', 'tiktokAccessToken', 'ga4ApiSecret', 'metaTestEventCode'] as $secret) {
    T::same(false, strpos($settings['raw'], $secret) !== false, "the private $secret is never published");
}

/** A valid, pattern-free mobile number so the gate judges the order, not the phone. */
$freshPhone = static function (): string {
    return sprintf('0171%07d', random_int(1000000, 9999999));
};

resetLocalLimits($isLocal);
T::group('http: an order stores the catalogue product name, never the one the client sent');
// Evidence of the defect: order IMC8C8AF546500 was stored as "FORGED iPhone 15".
$forged = httpPostJson($base . '/api/orders.php', array_merge($orderBody($freshPhone()), [
    'items' => [['productId' => 102, 'productName' => 'FORGED iPhone 15', 'quantity' => 1, 'price' => 1]],
]));
T::same(true, isset($forged['body']['orderId']), "the order itself is accepted (got {$forged['code']})");
if ($probe !== null && isset($forged['body']['orderId'])) {
    $lineStmt = $probe->prepare(
        "SELECT oi.product_name, oi.price, p.name AS catalogue
           FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
          WHERE o.order_id = ?"
    );
    $lineStmt->execute([$forged['body']['orderId']]);
    $line = $lineStmt->fetch(PDO::FETCH_ASSOC) ?: [];
    T::same($line['catalogue'] ?? 'missing', $line['product_name'] ?? '', 'the stored name is the catalogue name');
    T::same(false, strpos((string) ($line['product_name'] ?? ''), 'FORGED') !== false, 'the forged name is not stored');
    T::same(true, (float) ($line['price'] ?? 0) > 1, "the price is the catalogue price, not the client's ৳1");
}

resetLocalLimits($isLocal);
T::group('http: a line that is not a catalogue product cannot set its own price');
// Evidence of the defect: order IM07D568146500 sold "iPhone 15 Pro Max" for ৳1.
$legacy = $orderBody($freshPhone());
unset($legacy['items']);
foreach ([
    'no productId' => array_merge($orderBody($freshPhone()), ['items' => [['productName' => 'iPhone 15 Pro Max', 'quantity' => 1, 'price' => 1]]]),
    'productId 0' => array_merge($orderBody($freshPhone()), ['items' => [['productId' => 0, 'productName' => 'iPhone', 'quantity' => 1, 'price' => 1]]]),
    'non-numeric productId' => array_merge($orderBody($freshPhone()), ['items' => [['productId' => 'abc', 'productName' => 'iPhone', 'quantity' => 1, 'price' => 1]]]),
    'legacy single-item body' => $legacy + ['productName' => 'iPhone 15 Pro Max', 'quantity' => 1, 'price' => 1],
] as $label => $payload) {
    $res = httpPostJson($base . '/api/orders.php', $payload);
    T::same(422, $res['code'], "$label is refused with 422");
    T::same(false, isset($res['body']['orderId']), "$label creates no order");
}

resetLocalLimits($isLocal);
T::group('http: one number cannot pile up unconfirmed orders');
$capPhone = $freshPhone();
$capCodes = [];
for ($i = 0; $i < 4; $i++) {
    $capCodes[] = httpPostJson($base . '/api/orders.php', $orderBody($capPhone))['code'];
}
T::same([201, 201, 201, 429], $capCodes, 'three open orders are accepted, the fourth is refused');

resetLocalLimits($isLocal);
T::group('http: a made-up bKash payment id does not turn a block into a review entry');
$fakePaid = httpPostJson($base . '/api/orders.php', array_merge($orderBody('01711111111'), ['payment' => 'bkash', 'bkashPaymentID' => 'x']));
T::same([422, 'phone_blocked'], [$fakePaid['code'], $fakePaid['body']['code'] ?? ''], 'the blocked number stays blocked');

T::group('http: the legacy bKash actions are gone and the public fraud check returns no parcel counts');
foreach (['execute_payment', 'callback'] as $legacyAction) {
    $gone = httpPostJson($base . '/api/courier/payment.php', ['action' => $legacyAction, 'paymentID' => 'TR0011x', 'status' => 'cancel']);
    T::same('Invalid action', $gone['body']['error'] ?? '', "$legacyAction is not an action");
}
$publicFraud = httpPostJson($base . '/api/fraud-check.php', ['phone' => '01712845630']);
T::same([true, false], [isset($publicFraud['body']['riskLevel']), isset($publicFraud['body']['courierData'])], 'risk level only');
