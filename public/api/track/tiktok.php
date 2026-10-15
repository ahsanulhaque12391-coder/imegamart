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
if (!preg_match('/^[A-Za-z]{2,40}$/', $relayName) || in_array(strtolower($relayName), ['purchase', 'completepayment'], true)) {
    http_response_code(400);
    echo json_encode(['success' => false, 'error' => 'Event not accepted']);
    exit;
}

// ── Load credentials from DB (secure — never from frontend) ──
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../utils/client_ip.php';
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
    'Purchase' => 'CompletePayment',
    'CompletePayment' => 'CompletePayment',
    'Search' => 'Search',
];

$rawEventName = $input['event_name'] ?? 'Pageview';
$eventName = $eventMap[$rawEventName] ?? $rawEventName;

// Build user data — accept pre-hashed or raw fields
$userData = [];
$rawUser = $input['user_data'] ?? [];

// Email: pre-hashed (em) or raw
if (!empty($rawUser['em']) && strlen($rawUser['em']) === 64) {
    $userData['email'] = $rawUser['em'];
} elseif (!empty($rawUser['email'])) {
    $userData['email'] = hash('sha256', strtolower(trim($rawUser['email'])));
}

// Phone: pre-hashed (ph) or raw
if (!empty($rawUser['ph']) && strlen($rawUser['ph']) === 64) {
    $userData['phone'] = $rawUser['ph'];
} elseif (!empty($rawUser['phone'])) {
    $phone = preg_replace('/[^0-9]/', '', $rawUser['phone']);
    while (strlen($phone) > 11 && substr($phone, 0, 2) === '88') {
        $phone = substr($phone, 2);
    }
    $phone = '88' . $phone;
    $userData['phone'] = hash('sha256', $phone);
}

// Validated against TRUSTED_PROXIES rather than trusting X-Forwarded-For raw.
$userData['ip'] = trustedClientIp();
$userData['user_agent'] = $rawUser['client_user_agent'] ?? ($_SERVER['HTTP_USER_AGENT'] ?? '');

$fpc = (string) ($_COOKIE['_imm_uid'] ?? $rawUser['fpc_id'] ?? '');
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

// Build event properties
$properties = [];
if (!empty($input['custom_data'])) {
    $cd = $input['custom_data'];
    if (isset($cd['value'])) $properties['value'] = (float) $cd['value'];
    if (isset($cd['currency'])) $properties['currency'] = $cd['currency'];
    if (!empty($cd['content_ids'])) {
        $properties['contents'] = array_map(function ($id) {
            return ['content_id' => $id, 'content_type' => 'product'];
        }, $cd['content_ids']);
    } elseif (!empty($cd['contents'])) {
        $properties['contents'] = array_map(function ($c) {
            return [
                'content_id' => $c['id'] ?? '',
                'content_type' => 'product',
                'quantity' => $c['quantity'] ?? 1,
                'price' => $c['item_price'] ?? 0,
            ];
        }, $cd['contents']);
    }
    if (!empty($cd['order_id'])) $properties['order_id'] = $cd['order_id'];
    if (!empty($cd['search_string'])) $properties['query'] = $cd['search_string'];
}

$event = [
    'event' => $eventName,
    'event_id' => $input['event_id'] ?? uniqid('tt_'),
    'timestamp' => date('c', $input['event_time'] ?? time()),
    'context' => [
        'user' => $userData,
        'page' => [
            'url' => $input['page_url'] ?? '',
        ],
        'ip' => $userData['ip'] ?? '',
        'user_agent' => $userData['user_agent'] ?? '',
    ],
    'properties' => $properties,
];

// Send to TikTok Events API
$url = "https://business-api.tiktok.com/open_api/v1.3/event/track/";
$payload = json_encode([
    'pixel_code' => $pixelId,
    'event' => [$event],
]);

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
    echo json_encode(['success' => false, 'error' => 'cURL error: ' . $curlError]);
    exit;
}

echo json_encode([
    'success' => $httpCode >= 200 && $httpCode < 300,
    'http_code' => $httpCode,
    'response' => json_decode($response, true),
]);
