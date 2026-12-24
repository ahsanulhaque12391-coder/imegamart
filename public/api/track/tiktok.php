<?php
/**
 * TikTok Events API server-side event forwarder.
 * Reads access token from DB (tracking_config) — never from frontend.
 */
header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    echo json_encode(['success' => false, 'error' => 'POST only']);
    exit;
}

$input = json_decode(file_get_contents('php://input'), true);
if (!$input) {
    echo json_encode(['success' => false, 'error' => 'Invalid JSON']);
    exit;
}
// Purchases go to the ad platforms only from the server, when an admin confirms
// the order (purchaseOnOrderConfirmed). This public relay must never forward one,
// or anyone could post fake sales and skew ad optimisation.
$relayName = (string) ($input['event_name'] ?? 'PageView');
$relayAllowed = ['PageView', 'ViewContent', 'ViewItemList', 'Search', 'AddToCart', 'RemoveFromCart', 'ViewCart', 'InitiateCheckout', 'AddShippingInfo', 'AddPaymentInfo', 'Contact'];
if (!in_array($relayName, $relayAllowed, true)) {
    http_response_code(400);
    echo json_encode(['success' => false, 'error' => 'Event not accepted']);
    exit;
}
// The shop's own browser and a robot are no customers: nothing they do is forwarded.
require_once __DIR__ . '/../utils/staff_browser.php';
if (isStaffBrowser() || isRobot()) {
    echo json_encode(['success' => true, 'skipped' => isStaffBrowser() ? 'staff' : 'robot']);
    exit;
}
// Bangladesh carriers put many visitors behind one CGNAT address, so the
// per-visitor limit is keyed on IP + our _imm_uid cookie; the per-IP ceiling
// only catches floods. Every 429 is logged so real traffic being cut shows up.
require_once __DIR__ . '/../middleware/rate_limit.php';
require_once __DIR__ . '/../utils/logger.php'; // the limiter runs before config.php is loaded
$relay429 = function (string $scope) use ($relayName): void {
    serverLog('Relay 429 (' . $scope . ') ' . $relayName . ' ip=' . ($_SERVER['REMOTE_ADDR'] ?? '?') . ' uid=' . substr((string) ($_COOKIE['_imm_uid'] ?? ''), 0, 12), 'WARN');
};
rateLimit('track_relay_ip', 1000, 60, null, fn() => $relay429('ip'));
$relayVisitor = preg_replace('/[^A-Za-z0-9._-]/', '', (string) ($_COOKIE['_imm_uid'] ?? ''));
if ($relayVisitor !== '') {
    rateLimit('track_relay_visitor', 60, 60, $relayVisitor, fn() => $relay429('visitor'));
}

// ── Load credentials from DB (secure — never from frontend) ──
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../utils/client_ip.php';
require_once __DIR__ . '/../utils/server_tracking.php';
$pdo = getDB();
$stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'tracking_config'");
$stmt->execute();
$row = $stmt->fetch();

$pixelId = '';
$accessToken = '';

if ($row) {
    $cfg = json_decode($row['setting_value'], true);
    if (is_array($cfg)) {
        $pixelId = $cfg['tiktokPixelId'] ?? '';
        $accessToken = $cfg['tiktokAccessToken'] ?? '';
    }
}

if (!$pixelId || !$accessToken) {
    echo json_encode(['success' => false, 'error' => 'TikTok Events API not configured on server']);
    exit;
}

// Map FB-style event names to TikTok
$eventMap = [
    'PageView' => 'Pageview',
    'ViewContent' => 'ViewContent',
    'AddToCart' => 'AddToCart',
    'InitiateCheckout' => 'InitiateCheckout',
    'AddPaymentInfo' => 'AddPaymentInfo',
    'Purchase' => 'Purchase',
    'Search' => 'Search',
    'Contact' => 'Contact',
];

$rawEventName = $input['event_name'] ?? 'Pageview';
$eventName = $eventMap[$rawEventName] ?? $rawEventName;

// Build user data — accept pre-hashed or raw fields
$userData = [];
$rawUser = $input['user_data'] ?? [];

// Email: pre-hashed (em) or raw
if (!empty($rawUser['em']) && strlen($rawUser['em']) === 64 && !trackingIsShopEmailHash((string) $rawUser['em'])) {
    $userData['email'] = $rawUser['em'];
} elseif (!empty($rawUser['email']) && trackingCustomerEmail($rawUser['email']) !== '') {
    $userData['email'] = hash('sha256', strtolower(trim($rawUser['email'])));
}

// Phone: pre-hashed (ph) or raw. The shop's own numbers are never a customer
// match key (test orders carry them as customer phone).
if (!empty($rawUser['ph']) && strlen($rawUser['ph']) === 64 && !trackingIsShopPhoneHash((string) $rawUser['ph'])) {
    $userData['phone'] = $rawUser['ph'];
} elseif (!empty($rawUser['phone']) && !trackingIsShopPhone($rawUser['phone'])) {
    $phone = preg_replace('/[^0-9]/', '', $rawUser['phone']);
    while (strlen($phone) > 11 && substr($phone, 0, 2) === '88') {
        $phone = substr($phone, 2);
    }
    // TikTok hashes E.164 WITH the plus sign; Meta (facebook.php) hashes digits only.
    $userData['phone'] = hash('sha256', '+88' . $phone);
}

// Validated against TRUSTED_PROXIES rather than trusting X-Forwarded-For raw.
$userData['ip'] = trustedClientIp();
$userData['user_agent'] = $rawUser['client_user_agent'] ?? ($_SERVER['HTTP_USER_AGENT'] ?? '');

$fpc = (string) ($_COOKIE['_imm_uid'] ?? $rawUser['fpc_id'] ?? '');
// Returning customer: fill hashed email/phone from last order in this browser.
if ($fpc !== '' && (empty($userData['email']) || empty($userData['phone']))) {
    require_once __DIR__ . '/../utils/server_tracking.php';
    $known = trackingKnownCustomer($pdo, $fpc);
    if (empty($userData['email']) && !empty($known['em'])) $userData['email'] = $known['em'];
    if (empty($userData['phone']) && !empty($known['ph_tt'])) $userData['phone'] = $known['ph_tt'];
}
if (!empty($rawUser['external_id'])) {
    $userData['external_id'] = hash('sha256', $rawUser['external_id']);
} elseif ($fpc !== '') {
    $userData['external_id'] = hash('sha256', $fpc);
}

// TikTok click ID
$ttclid = (string) ($_COOKIE['_ttclid'] ?? $rawUser['ttclid'] ?? '');
if ($ttclid !== '') {
    $userData['ttclid'] = $ttclid;
}
// The pixel's own browser cookie: lets TikTok match this server copy to the
// same visitor the pixel saw (and dedupe against it).
$ttp = (string) ($_COOKIE['_ttp'] ?? '');
if ($ttp !== '') {
    $userData['ttp'] = $ttp;
}

// Build event properties
$properties = [];
if (!empty($input['custom_data'])) {
    $cd = $input['custom_data'];
    if (isset($cd['value'])) $properties['value'] = (float) $cd['value'];
    if (isset($cd['currency'])) $properties['currency'] = $cd['currency'];
    // contents first: it carries quantity/price; content_ids alone loses both.
    if (!empty($cd['contents'])) {
        $properties['contents'] = array_map(function ($c) {
            return [
                'content_id' => (string) ($c['id'] ?? ''),
                'content_type' => 'product',
                'quantity' => $c['quantity'] ?? 1,
                'price' => $c['item_price'] ?? $c['price'] ?? 0,
            ];
        }, $cd['contents']);
    } elseif (!empty($cd['content_ids'])) {
        $properties['contents'] = array_map(function ($id) {
            return ['content_id' => (string) $id, 'content_type' => 'product'];
        }, $cd['content_ids']);
    }
    if (!empty($cd['order_id'])) $properties['order_id'] = $cd['order_id'];
    if (!empty($cd['search_string'])) $properties['query'] = $cd['search_string'];
    if (!empty($properties['contents'])) $properties['content_type'] = 'product';
}

// Events API v1.3 shape (event_source + event_source_id + data[]). The old
// v1.2 body (pixel_code + event[] + ISO timestamp + context{}) is answered
// with HTTP 400 code 40002 by this endpoint, so nothing was ever recorded.
$event = [
    'event' => $eventName,
    'event_time' => (int) ($input['event_time'] ?? time()),
    'event_id' => (string) ($input['event_id'] ?? uniqid('tt_')),
    'user' => $userData,
    'page' => [
        'url' => (string) ($input['page_url'] ?? ''),
        'referrer' => (string) ($input['referrer'] ?? ($_SERVER['HTTP_REFERER'] ?? '')),
    ],
    'properties' => (object) $properties,
];

// Send to TikTok Events API
$url = "https://business-api.tiktok.com/open_api/v1.3/event/track/";
$body = [
    'event_source' => 'web',
    'event_source_id' => $pixelId,
    'data' => [$event],
];
// Optional: TikTok Events Manager -> Test events shows events carrying the
// panel's code and does not count them. Only a short code shape is forwarded.
$testCode = strtoupper(trim((string) ($input['test_event_code'] ?? '')));
if (preg_match('/^TEST[0-9A-Z]{3,12}$/', $testCode)) {
    $body['test_event_code'] = $testCode;
}
$payload = json_encode($body);

$ch = curl_init($url);
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => $payload,
    CURLOPT_HTTPHEADER => [
        'Content-Type: application/json',
        'Access-Token: ' . $accessToken,
    ],
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 10,
    CURLOPT_SSL_VERIFYPEER => true,
]);

$response = curl_exec($ch);
$httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
$curlError = curl_error($ch);
curl_close($ch);

if ($curlError) {
    if (function_exists('serverLog')) serverLog('TikTok Events API cURL error for ' . $relayName . ': ' . $curlError, 'ERROR');
    echo json_encode(['success' => false, 'error' => 'Relay unavailable']);
    exit;
}

$decoded = json_decode($response, true);
// TikTok answers HTTP 200 with a non-zero "code" for rejected payloads, so the
// body decides — and a rejection is logged, or the failure stays invisible.
$ok = $httpCode >= 200 && $httpCode < 300 && (int) ($decoded['code'] ?? 0) === 0;
if (!$ok && function_exists('serverLog')) {
    serverLog('TikTok Events API rejected ' . $eventName . ': HTTP ' . $httpCode . ' ' . substr((string) $response, 0, 300), 'ERROR');
}
// Upstream error bodies stay in the server log; the browser learns only success or not.
echo json_encode($ok ? ['success' => true] : ['success' => false, 'error' => 'Event not accepted']);
