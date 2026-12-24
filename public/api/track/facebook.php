<?php
/**
 * Facebook Conversions API (CAPI) server-side event forwarder.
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
$testEventCode = '';

if ($row) {
    $cfg = json_decode($row['setting_value'], true);
    if (is_array($cfg)) {
        $pixelId = $cfg['fbPixelId'] ?? '';
        $accessToken = $cfg['fbAccessToken'] ?? '';
        $testEventCode = $cfg['fbTestEventCode'] ?? '';
    }
}

if (!$pixelId || !$accessToken) {
    echo json_encode(['success' => false, 'error' => 'FB CAPI not configured on server']);
    exit;
}

// Build user_data — accept pre-hashed (em/ph/fn/ln/ct) or raw fields
$userData = [];
$rawUser = $input['user_data'] ?? [];

// Email: accept pre-hashed 'em' or raw 'email'
if (!empty($rawUser['em']) && strlen($rawUser['em']) === 64 && !trackingIsShopEmailHash((string) $rawUser['em'])) {
    $userData['em'] = [$rawUser['em']];
} elseif (!empty($rawUser['email']) && trackingCustomerEmail($rawUser['email']) !== '') {
    $userData['em'] = [hash('sha256', strtolower(trim($rawUser['email'])))];
}

// Phone: accept pre-hashed 'ph' or raw 'phone'. The shop's own numbers are
// never a customer match key (test orders carry them as customer phone).
if (!empty($rawUser['ph']) && strlen($rawUser['ph']) === 64 && !trackingIsShopPhoneHash((string) $rawUser['ph'])) {
    $userData['ph'] = [$rawUser['ph']];
} elseif (!empty($rawUser['phone']) && !trackingIsShopPhone($rawUser['phone'])) {
    $phone = preg_replace('/[^0-9]/', '', $rawUser['phone']);
    // Strip all leading 88 prefixes to prevent double-prefix
    while (strlen($phone) > 11 && substr($phone, 0, 2) === '88') {
        $phone = substr($phone, 2);
    }
    $phone = '88' . $phone;
    $userData['ph'] = [hash('sha256', $phone)];
}

// Name: accept pre-hashed fn/ln
if (!empty($rawUser['fn']) && strlen($rawUser['fn']) === 64) {
    $userData['fn'] = [$rawUser['fn']];
}
if (!empty($rawUser['ln']) && strlen($rawUser['ln']) === 64) {
    $userData['ln'] = [$rawUser['ln']];
}

// City/Country
if (!empty($rawUser['ct']) && strlen($rawUser['ct']) === 64) {
    $userData['ct'] = [$rawUser['ct']];
} elseif (!empty($rawUser['city'])) {
    // Sent raw: Meta only matches the roman district name, which the browser cannot derive.
    $city = trackingCityKey((string) $rawUser['city']);
    if ($city !== '') $userData['ct'] = [hash('sha256', $city)];
}
if (!empty($rawUser['country'])) {
    $userData['country'] = hash('sha256', strtolower($rawUser['country']));
}

// IP from the server. trustedClientIp() validates X-Forwarded-For against
// TRUSTED_PROXIES instead of believing it: behind Cloudflare the raw header is
// a comma-separated LIST, which Meta rejects as an invalid address, and with
// no proxy at all it is attacker-controlled.
$userData['client_ip_address'] = trustedClientIp();
$userData['client_user_agent'] = $rawUser['client_user_agent'] ?? ($_SERVER['HTTP_USER_AGENT'] ?? '');

// The COOKIE wins over whatever the browser put in the payload. track/identity.php
// sets these server-side precisely so they survive Safari's 7-day cap on
// script-written cookies; preferring the browser's copy would hand that back.
$userData['fbc'] = (string) ($_COOKIE['_fbc'] ?? $rawUser['fbc'] ?? '');
$userData['fbp'] = (string) ($_COOKIE['_fbp'] ?? $rawUser['fbp'] ?? '');
// The ad click's first event can arrive before track/identity.php has set _fbc:
// take the click id from the landing URL itself so that event still attributes.
if ($userData['fbc'] === '') {
    parse_str((string) parse_url((string) ($input['page_url'] ?? ''), PHP_URL_QUERY), $query);
    $fbclid = trim((string) ($query['fbclid'] ?? ''));
    if (preg_match('/^[A-Za-z0-9_\-]{10,500}$/', $fbclid)) {
        $userData['fbc'] = 'fb.1.' . (int) floor(microtime(true) * 1000) . '.' . $fbclid;
    }
}
if ($userData['fbc'] === '') unset($userData['fbc']);
if ($userData['fbp'] === '') unset($userData['fbp']);

if (!empty($rawUser['external_id'])) {
    $userData['external_id'] = hash('sha256', $rawUser['external_id']);
}
// First-party cookie as fallback external_id — again from the server's copy.
$fpc = (string) ($_COOKIE['_imm_uid'] ?? $rawUser['fpc_id'] ?? '');
if (empty($userData['external_id']) && $fpc !== '') {
    $userData['external_id'] = hash('sha256', $fpc);
}

// A returning customer: fill what this event lacks from the last order placed
// in this browser, so every page view of a known buyer matches, not only checkout.
if ($fpc !== '') {
    foreach (trackingKnownCustomer($pdo, $fpc) as $key => $hash) {
        if ($key === 'ph_tt') continue; // TikTok-format hash; Meta rejects unknown keys
        if (empty($userData[$key])) $userData[$key] = [$hash];
    }
}

// Build event
$event = [
    'event_name' => $input['event_name'] ?? 'PageView',
    'event_time' => $input['event_time'] ?? time(),
    'event_id' => $input['event_id'] ?? uniqid('evt_'),
    'event_source_url' => $input['page_url'] ?? '',
    'action_source' => 'website',
    'user_data' => $userData,
];

if (!empty($input['custom_data'])) {
    $event['custom_data'] = $input['custom_data'];
    // catalog ids are item_group_id = product id, so Meta must match on product_group
    if (!empty($input['custom_data']['content_ids']) && empty($input['custom_data']['content_type'])) {
        $event['custom_data']['content_type'] = 'product_group';
    }
}

// Build Graph API payload
$graphPayload = [
    'data' => [$event],
    'access_token' => $accessToken,
];

// Use test_event_code from DB config (or override from input for admin testing)
$tec = $testEventCode; // only the admin-set code; a visitor must not divert events to Test Events
if (!empty($tec)) {
    $graphPayload['test_event_code'] = $tec;
}

// Send to Facebook Graph API
$url = 'https://graph.facebook.com/' . META_GRAPH_VERSION . "/{$pixelId}/events";
$payload = json_encode($graphPayload);

$ch = curl_init($url);
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => $payload,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 10,
    CURLOPT_SSL_VERIFYPEER => true,
]);

$response = curl_exec($ch);
$httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
$curlError = curl_error($ch);
curl_close($ch);

if ($curlError) {
    serverLog('Meta CAPI relay cURL error for ' . $relayName . ': ' . $curlError, 'ERROR');
    echo json_encode(['success' => false, 'error' => 'Relay unavailable']);
    exit;
}

$decoded = json_decode($response, true);
// Meta answers 200 with events_received; anything else (or an error body) is a failure.
$ok = $httpCode >= 200 && $httpCode < 300 && (int) ($decoded['events_received'] ?? 0) >= 1;
if (!$ok) {
    serverLog('Meta CAPI relay rejected ' . $relayName . ': HTTP ' . $httpCode . ' ' . substr((string) $response, 0, 300), 'ERROR');
}
// Upstream error bodies stay in the server log; the browser learns only success or not.
echo json_encode($ok ? ['success' => true] : ['success' => false, 'error' => 'Event not accepted']);
