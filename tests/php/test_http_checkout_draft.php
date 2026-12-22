<?php
/**
 * The public draft endpoint and the admin Leads/Telegram APIs over HTTP
 * against the LOCAL site (http://localhost:8090). Synthetic data only; the
 * created drafts and the test order are local rows. Never runs elsewhere.
 */

$cdBase = rtrim(getenv('TEST_BASE_URL') ?: 'http://localhost:8090', '/');
if (!preg_match('#^https?://(localhost|127\.0\.0\.1)(:\d+)?$#', $cdBase)) {
    T::group('http/checkout-draft: SKIPPED (local site only)');
    return;
}

/** @return array{code:int, headers:string, raw:string, body:mixed, cookies:array<string,string>} */
$cdRequest = static function (string $method, string $path, $payload = null, array $headers = [], string $cookie = '') use ($cdBase): array {
    $ch = curl_init($cdBase . $path);
    $h = $headers;
    if (is_array($payload)) {
        $h[] = 'Content-Type: application/json';
    }
    $opts = [CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true, CURLOPT_TIMEOUT => 20, CURLOPT_HTTPHEADER => $h];
    if ($payload !== null) {
        $opts[CURLOPT_POSTFIELDS] = is_array($payload) ? json_encode($payload) : (string) $payload;
    }
    if ($cookie !== '') {
        $opts[CURLOPT_COOKIE] = $cookie;
        if (preg_match('/im_csrf=([^;]+)/', $cookie, $m)) {
            $opts[CURLOPT_HTTPHEADER][] = "X-CSRF-Token: $m[1]";
        }
    }
    curl_setopt_array($ch, $opts);
    $response = (string) curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $size = (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    curl_close($ch);
    $headersRaw = substr($response, 0, $size);
    $raw = substr($response, $size);
    preg_match_all('/^Set-Cookie:\s*([^=]+)=([^;\r\n]*)/mi', $headersRaw, $m, PREG_SET_ORDER);
    $cookies = [];
    foreach ($m as $c) {
        $cookies[trim($c[1])] = $c[2];
    }
    return ['code' => $code, 'headers' => $headersRaw, 'raw' => $raw, 'body' => json_decode($raw, true), 'cookies' => $cookies];
};

try {
    $cdDb = new PDO('mysql:host=127.0.0.1;dbname=imegamart_local;charset=utf8mb4', 'root', '', [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    testTopUpLocalStock($cdDb);
} catch (PDOException $e) {
    T::group('http/checkout-draft: SKIPPED (local database unavailable)');
    return;
}

$cdPhone = static fn (): string => sprintf('0171%07d', random_int(1000000, 9999999));
$cdDraft = static fn (string $phone, array $over = []): array => array_merge([
    'action' => 'save', 'name' => 'টেস্ট ক্রেতা', 'phone' => $phone, 'items' => [['productId' => 102, 'quantity' => 1, 'variant' => '']],
    'source' => 'cart', 'mode' => 'automatic', 'clientSeq' => 1,
], $over);
$cdRefs = [];
/** A column's value, where SQL NULL stays null (`??` would hide it). */
$cdCol = static fn ($row, string $key) => is_array($row) && array_key_exists($key, $row) ? $row[$key] : 'missing';

T::group('http/checkout-draft: request hardening');
T::same(405, $cdRequest('GET', '/api/checkout-draft.php')['code'], 'GET is refused');
T::same(415, $cdRequest('POST', '/api/checkout-draft.php', 'name=x', ['Content-Type: application/x-www-form-urlencoded'])['code'],
    'a plain cross-site form post is refused (JSON only)');
T::same(403, $cdRequest('POST', '/api/checkout-draft.php', $cdDraft($cdPhone()), ['Origin: https://evil.example'])['code'], 'a foreign Origin is refused');
T::same(403, $cdRequest('POST', '/api/checkout-draft.php', $cdDraft($cdPhone()), ['Sec-Fetch-Site: cross-site'])['code'], 'a cross-site fetch is refused');

T::group('http/checkout-draft: automatic capture, ownership and minimal responses');
$partial = $cdRequest('POST', '/api/checkout-draft.php', $cdDraft('0171'));
T::same([200, false], [$partial['code'], $partial['body']['saved'] ?? null], 'incomplete details are not saved');
T::same(false, isset($partial['cookies']['im_checkout']), '…and leave no session cookie behind');

$legacy = $cdRequest('POST', '/api/checkout-draft.php', $cdDraft($cdPhone(), ['consent' => ['granted' => false], 'mode' => null]));
T::same(true, $legacy['body']['saved'] ?? null, 'a legacy client sending consent=false is still captured (the flag no longer gates capture)');
$cdRefs[] = (string) ($legacy['body']['attemptRef'] ?? '');

$phoneA = $cdPhone();
$saved = $cdRequest('POST', '/api/checkout-draft.php', $cdDraft($phoneA));
$cookieA = $saved['cookies']['im_checkout'] ?? '';
T::ok(($saved['body']['saved'] ?? false) === true && preg_match('/^CA[0-9a-f]{24}$/', (string) ($saved['body']['attemptRef'] ?? '')) === 1, 'a valid draft is saved automatically, no checkbox');
$cdRefs[] = (string) ($saved['body']['attemptRef'] ?? '');
$capture = $cdDb->prepare('SELECT capture_mode, captured_at, consent_purpose, consent_version, consent_at FROM checkout_attempts WHERE attempt_ref = ?');
$capture->execute([(string) ($saved['body']['attemptRef'] ?? '')]);
$captureRow = $capture->fetch() ?: [];
T::same(['automatic', true, null, null, null], [$cdCol($captureRow, 'capture_mode'), !empty($captureRow['captured_at']),
    $cdCol($captureRow, 'consent_purpose'), $cdCol($captureRow, 'consent_version'), $cdCol($captureRow, 'consent_at')],
    'the row records capture mode and time; no consent record is fabricated');
T::ok(preg_match('/^[0-9a-f]{64}$/', $cookieA) === 1, 'the browser gets an opaque session secret');
T::ok(stripos($saved['headers'], 'HttpOnly') !== false && stripos($saved['headers'], 'SameSite=Strict') !== false, 'the draft cookie is HttpOnly and SameSite=Strict');
T::ok(strpos($saved['raw'], $phoneA) === false && strpos($saved['raw'], 'টেস্ট ক্রেতা') === false, 'the response echoes no personal data');
$refA = (string) ($saved['body']['attemptRef'] ?? '');

$forged = $cdRequest('POST', '/api/checkout-draft.php', $cdDraft($cdPhone(), ['attemptRef' => $refA, 'name' => 'অন্য কেউ']));
T::ok(($forged['body']['attemptRef'] ?? '') !== $refA, 'presenting someone else\'s attempt id creates a separate draft');
$rowA = $cdDb->prepare('SELECT customer_name, state FROM checkout_attempts WHERE attempt_ref = ?');
$rowA->execute([$refA]);
T::same('টেস্ট ক্রেতা', $rowA->fetch()['customer_name'] ?? null, 'the original draft was not touched');
$forgedCookie = (string) ($forged['cookies']['im_checkout'] ?? '');
$forgedRef = (string) ($forged['body']['attemptRef'] ?? '');
$cdRefs[] = $forgedRef;

$blocked = $cdRequest('POST', '/api/checkout-draft.php', $cdDraft('01711111111', ['clientSeq' => 2]), [], 'im_checkout=' . $forgedCookie);
$incomplete = $cdRequest('POST', '/api/checkout-draft.php', $cdDraft('0171', ['clientSeq' => 3]), [], 'im_checkout=' . $forgedCookie);
T::same($incomplete['raw'], $blocked['raw'], 'a blocked number gets the same answer as an incomplete one');
// The blocked number closed that draft (risk); start a fresh one for this session.
$forged = $cdRequest('POST', '/api/checkout-draft.php', $cdDraft($cdPhone(), ['name' => 'অন্য কেউ', 'clientSeq' => 4]), [], 'im_checkout=' . $forgedCookie);
$forgedRef = (string) ($forged['body']['attemptRef'] ?? '');
$cdRefs[] = $forgedRef;

T::group('http/checkout-draft: invalidated details, discard and order linkage');
$rowOf = $cdDb->prepare('SELECT state, phone, customer_name FROM checkout_attempts WHERE attempt_ref = ?');
$stale = $cdRequest('POST', '/api/checkout-draft.php', ['action' => 'discard', 'reason' => 'consent_withdrawn'], [], 'im_checkout=' . $forgedCookie);
$rowOf->execute([$forgedRef]);
$afterStale = $rowOf->fetch() ?: [];
T::same([false, 'active', true], [$stale['body']['saved'] ?? null, $afterStale['state'] ?? null, ($afterStale['phone'] ?? null) !== null],
    'a stale page\'s "consent withdrawn" (the removed checkbox) no longer deletes the current draft');
$cleared = $cdRequest('POST', '/api/checkout-draft.php', ['action' => 'clear_contact', 'clientSeq' => 50], [], 'im_checkout=' . $forgedCookie);
$rowOf->execute([$forgedRef]);
$afterClear = $rowOf->fetch() ?: [];
T::same([false, 'active', null, null], [$cleared['body']['saved'] ?? null, $cdCol($afterClear, 'state'), $cdCol($afterClear, 'phone'), $cdCol($afterClear, 'customer_name')],
    'details replaced by invalid ones are forgotten; the draft stays open for a correction');
$discard = $cdRequest('POST', '/api/checkout-draft.php', ['action' => 'discard', 'reason' => 'customer_discarded'], [], 'im_checkout=' . $forgedCookie);
T::same(false, $discard['body']['saved'] ?? null, 'discard answers generically');
$rowOf->execute([$forgedRef]);
T::same('discarded', ($rowOf->fetch() ?: [])['state'] ?? null, 'an explicit discard still closes the draft');

$order = $cdRequest('POST', '/api/orders.php', [
    'customerName' => 'টেস্ট ক্রেতা', 'customerPhone' => $phoneA, 'district' => 'ঢাকা', 'address' => 'পরীক্ষামূলক ঠিকানা',
    'payment' => 'cod', 'items' => [['productId' => 102, 'quantity' => 1]], 'checkoutAttemptRef' => $refA,
], [], 'im_checkout=' . $cookieA);
T::same(201, $order['code'], 'the order is accepted with the optional checkoutAttemptRef');
$linked = $cdDb->prepare('SELECT state, order_id FROM checkout_attempts WHERE attempt_ref = ?');
$linked->execute([$refA]);
$linkedRow = $linked->fetch();
T::same(['awaiting_confirmation', $order['body']['orderId'] ?? '?'], [$linkedRow['state'] ?? null, $linkedRow['order_id'] ?? null],
    'the same-session draft is linked and awaits confirmation (no lead alert)');
$noCookieOrder = $cdRequest('POST', '/api/orders.php', [
    'customerName' => 'টেস্ট ক্রেতা', 'customerPhone' => $cdPhone(), 'district' => 'ঢাকা', 'address' => 'পরীক্ষামূলক ঠিকানা',
    'payment' => 'cod', 'items' => [['productId' => 102, 'quantity' => 1]], 'checkoutAttemptRef' => $refA,
]);
T::same(201, $noCookieOrder['code'], 'an order that only names an attempt id (no session) still works…');
$linked->execute([$refA]);
T::same($order['body']['orderId'] ?? '?', $linked->fetch()['order_id'] ?? null, '…but cannot take over that draft');

T::group('http/checkout-draft: admin APIs require authentication and never expose secrets');
T::same(401, $cdRequest('GET', '/api/admin/leads.php')['code'], 'Leads requires sign-in');
T::same(401, $cdRequest('GET', '/api/admin/telegram.php')['code'], 'Telegram status requires sign-in');
T::same(401, $cdRequest('POST', '/api/admin/telegram.php', ['action' => 'test', 'alias' => 'OWNER', 'nonce' => str_repeat('a', 32)])['code'], 'a test send requires sign-in');
$adminCookie = testAdminLogin($cdBase)['cookie'];
if ($adminCookie !== '') {
    $status = $cdRequest('GET', '/api/admin/telegram.php?view=status', null, [], $adminCookie);
    T::same(200, $status['code'], 'an admin can read Telegram status');
    T::ok(!preg_match('~\d{5,15}:[A-Za-z0-9_-]{30,}~', $status['raw']) && stripos($status['raw'], '_TOKEN=') === false, 'the status response contains no token');
    $arbitrary = $cdRequest('POST', '/api/admin/telegram.php', ['action' => 'save_destination', 'alias' => 'NOTREGISTERED', 'enabled' => true, 'subLead' => true], [], $adminCookie);
    T::same(409, $arbitrary['code'], 'an unregistered destination cannot be activated from the browser');
    $badAlias = $cdRequest('POST', '/api/admin/telegram.php', ['action' => 'test', 'alias' => 'x; DROP', 'nonce' => str_repeat('a', 32)], [], $adminCookie);
    T::same(400, $badAlias['code'], 'an arbitrary recipient name is refused');
    $tpl = $cdRequest('POST', '/api/admin/telegram.php', ['action' => 'env_template', 'kind' => 'bot', 'alias' => 'LEADS'], [], $adminCookie);
    T::ok(strpos((string) ($tpl['body']['data']['text'] ?? ''), "TELEGRAM_BOT_LEADS_TOKEN=\n") !== false, 'the Add Bot guide returns blank .env lines');
    $leads = $cdRequest('GET', '/api/admin/leads.php?q=' . urlencode($phoneA), null, [], $adminCookie);
    $leadRow = $leads['body']['data']['rows'][0] ?? [];
    T::same(['awaiting_confirmation', 'ডেস্ক ল্যাম্প'], [$leadRow['state'] ?? null, isset($leadRow['items'][0]['name']) ? 'ডেস্ক ল্যাম্প' : null],
        'the Leads list shows the draft with catalogue-resolved products');
} else {
    T::group('http/checkout-draft: admin checks SKIPPED (no admin on this site)');
}

// Local cleanup of exactly the synthetic drafts this suite created.
$cdDb->exec("DELETE FROM checkout_attempts WHERE customer_name IN ('টেস্ট ক্রেতা', 'অন্য কেউ')");
$cdRefs = array_values(array_filter($cdRefs));
if ($cdRefs) {
    $cdDb->prepare('DELETE FROM checkout_attempts WHERE attempt_ref IN (' . implode(',', array_fill(0, count($cdRefs), '?')) . ')')->execute($cdRefs);
}
