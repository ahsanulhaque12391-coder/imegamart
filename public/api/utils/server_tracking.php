<?php
/**
 * Server-side tracking helper — fires CAPI events from PHP.
 * Used after order creation and bKash callback to guarantee conversion tracking
 * even if the browser closes before frontend pixel fires.
 */

require_once __DIR__ . '/client_ip.php';
require_once __DIR__ . '/areas.php';

// Bump when Meta deprecates it; track/facebook.php uses the same constant.
const META_GRAPH_VERSION = 'v23.0';

/**
 * Meta matches `ct` as lowercase roman letters only, but the shop stores
 * Bengali district names, whose hash never matches. The area slugs carry the
 * English district as their shared suffix ("chakaria-coxs-bazar" -> coxsbazar).
 */
function trackingCityKey(string $district): string
{
    static $byName = null;
    if ($byName === null) {
        $byName = [];
        foreach (areasMap() as $slug => $area) {
            $parts = explode('-', $slug);
            $prev = $byName[$area[1]] ?? null;
            if ($prev === null) {
                $byName[$area[1]] = $parts;
                continue;
            }
            $common = [];
            for ($i = 1; $i <= min(count($prev), count($parts)) && $prev[count($prev) - $i] === $parts[count($parts) - $i]; $i++) {
                array_unshift($common, $parts[count($parts) - $i]);
            }
            $byName[$area[1]] = $common;
        }
    }
    $district = trim($district);
    $roman = isset($byName[$district]) ? implode('', $byName[$district]) : $district;
    return preg_replace('/[^a-z]/', '', strtolower($roman)) ?? '';
}

/**
 * Generate a UUID v4 event ID for deduplication
 */
function generateServerEventId() {
    if (function_exists('random_bytes')) {
        $data = random_bytes(16);
        $data[6] = chr(ord($data[6]) & 0x0f | 0x40);
        $data[8] = chr(ord($data[8]) & 0x3f | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
    }
    return uniqid('evt_') . '_' . bin2hex(random_bytes(4));
}

/**
 * Normalize BD phone number: strip leading 88/+88, re-add 88
 */
function normalizePhoneForTracking($raw) {
    if (!$raw) return '';
    $digits = preg_replace('/[^0-9]/', '', $raw);
    while (strlen($digits) > 11 && substr($digits, 0, 2) === '88') {
        $digits = substr($digits, 2);
    }
    return '88' . $digits;
}

/**
 * Fire server-side Purchase event to FB CAPI and TikTok Events API.
 * This runs inside PHP — no browser dependency.
 *
 * @param array $orderData  Keys: order_id, total, items[], customer_name, customer_phone, customer_email, district
 * @param string|null $eventId  Optional event_id for dedup with frontend pixel
 */
function fireServerPurchaseEvent($orderData, $eventId = null) {
    if (!$eventId) {
        $eventId = generateServerEventId();
    }

    $payload = buildTrackingPayload('Purchase', $eventId, $orderData);

    // Fire both in sequence (non-blocking would need async — not available in basic PHP)
    fireToFacebookCAPI($payload);
    fireToTikTokCAPI($payload);

    if (function_exists('serverLog')) {
        serverLog("Server-side Purchase event fired: order={$orderData['order_id']}, event_id=$eventId, value={$orderData['total']}");
    }

    return $eventId;
}

/**
 * Fire any server-side event (ViewContent, AddToCart, etc.)
 */
function fireServerTrackingEvent($eventName, $eventId, $customData = [], $userData = []) {
    $orderData = array_merge($customData, $userData);
    $payload = buildTrackingPayload($eventName, $eventId, $orderData);
    fireToFacebookCAPI($payload);
    fireToTikTokCAPI($payload);
}

/**
 * Build a standardized tracking payload
 */
function buildTrackingPayload($eventName, $eventId, $orderData) {
    $phone = normalizePhoneForTracking($orderData['customer_phone'] ?? '');
    $email = strtolower(trim($orderData['customer_email'] ?? ''));
    $name = trim($orderData['customer_name'] ?? '');
    $district = trackingCityKey((string) ($orderData['district'] ?? ''));

    $userData = [
        'client_user_agent' => $_SERVER['HTTP_USER_AGENT'] ?? '',
        'country' => hash('sha256', 'bd'), // Meta wants it hashed, lowercase ISO code
    ];
    // Same visitor id the browser events carry (track/facebook.php), so Meta
    // ties the server Purchase to that visitor's ViewContent/AddToCart.
    $visitor = (string) ($_COOKIE['_imm_uid'] ?? '');
    if ($visitor !== '') $userData['external_id'] = hash('sha256', $visitor);

    // Ad click identifiers. These are NOT hashed: fbc/fbp/ttclid are opaque
    // click tokens, and hashing them would make the event unattributable.
    // fbc must be "fb.1.<click timestamp ms>.<fbclid>" — the browser builds it
    // when it first sees the parameter, because that timestamp is when the ad
    // was clicked, not when the order was placed.
    $fbc = trim((string) ($orderData['fbc'] ?? ''));
    $fbp = trim((string) ($orderData['fbp'] ?? ''));
    $fbclid = trim((string) ($orderData['fbclid'] ?? ''));
    if ($fbc === '' && $fbclid !== '') {
        // Fall back to stamping it now: a slightly late click time still
        // attributes, an absent fbc does not.
        $fbc = 'fb.1.' . (time() * 1000) . '.' . $fbclid;
    }
    if ($fbc !== '') $userData['fbc'] = $fbc;
    if ($fbp !== '') $userData['fbp'] = $fbp;

    $ttclid = trim((string) ($orderData['ttclid'] ?? ''));
    if ($ttclid !== '') $userData['ttclid'] = $ttclid;

    if ($email) $userData['em'] = hash('sha256', $email);
    if ($phone) $userData['ph'] = hash('sha256', $phone);
    if ($district) $userData['ct'] = hash('sha256', $district);

    if ($name) {
        $parts = preg_split('/\s+/', $name);
        $userData['fn'] = hash('sha256', strtolower($parts[0]));
        if (count($parts) > 1) {
            $userData['ln'] = hash('sha256', strtolower(implode(' ', array_slice($parts, 1))));
        }
    }

    // Build custom_data
    $customData = [
        'value' => floatval($orderData['total'] ?? 0),
        'currency' => 'BDT',
    ];

    if (!empty($orderData['order_id'])) {
        $customData['order_id'] = $orderData['order_id'];
    }

    if (!empty($orderData['items']) && is_array($orderData['items'])) {
        $customData['content_ids'] = [];
        $customData['contents'] = [];
        $customData['num_items'] = 0;
        foreach ($orderData['items'] as $item) {
            $id = $item['product_id'] ?? $item['productId'] ?? '';
            $qty = intval($item['quantity'] ?? 1);
            $price = floatval($item['price'] ?? 0);
            if ($id) $customData['content_ids'][] = (string)$id;
            $customData['contents'][] = ['id' => (string)$id, 'quantity' => $qty, 'item_price' => $price];
            $customData['num_items'] += $qty;
        }
    }

    return [
        'event_name' => $eventName,
        'event_id' => $eventId,
        'event_time' => time(),
        'user_data' => $userData,
        'custom_data' => $customData,
        'page_url' => ((!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http')
                      . '://' . ($_SERVER['HTTP_HOST'] ?? 'localhost'),
    ];
}

/**
 * Send event to Facebook CAPI directly (no HTTP call to our own endpoint)
 */
function fireToFacebookCAPI($payload) {
    try {
        $pdo = getDB();
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'tracking_config'");
        $stmt->execute();
        $row = $stmt->fetch();
        if (!$row) return;

        $cfg = json_decode($row['setting_value'], true);
        $pixelId = $cfg['fbPixelId'] ?? '';
        $accessToken = $cfg['fbAccessToken'] ?? '';
        if (!$pixelId || !$accessToken) return;

        $userData = $payload['user_data'];
        // Wrap array fields for FB format
        foreach (['em', 'ph', 'fn', 'ln', 'ct', 'country', 'external_id'] as $k) {
            if (!empty($userData[$k])) $userData[$k] = [$userData[$k]];
        }
        unset($userData['ttclid']); // TikTok's token; Meta rejects unknown keys.
        $userData['client_ip_address'] = trustedClientIp();

        $event = [
            'event_name' => $payload['event_name'],
            'event_time' => $payload['event_time'],
            'event_id' => $payload['event_id'],
            'event_source_url' => $payload['page_url'],
            'action_source' => 'website',
            'user_data' => $userData,
            'custom_data' => $payload['custom_data'],
        ];

        $graphPayload = [
            'data' => [$event],
            'access_token' => $accessToken,
        ];

        $testEventCode = $cfg['fbTestEventCode'] ?? '';
        if ($testEventCode) $graphPayload['test_event_code'] = $testEventCode;

        $url = 'https://graph.facebook.com/' . META_GRAPH_VERSION . "/{$pixelId}/events";
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => json_encode($graphPayload),
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 5,
            CURLOPT_SSL_VERIFYPEER => true,
        ]);
        $response = curl_exec($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if (function_exists('serverLog') && ($httpCode < 200 || $httpCode >= 300)) {
            serverLog("FB CAPI failed: HTTP $httpCode, response: $response", 'ERROR');
        }
    } catch (Exception $e) {
        if (function_exists('serverLog')) {
            serverLog("FB CAPI exception: " . $e->getMessage(), 'ERROR');
        }
    }
}

/**
 * Send event to TikTok Events API directly
 */
function fireToTikTokCAPI($payload) {
    try {
        $pdo = getDB();
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'tracking_config'");
        $stmt->execute();
        $row = $stmt->fetch();
        if (!$row) return;

        $cfg = json_decode($row['setting_value'], true);
        $pixelId = $cfg['tiktokPixelId'] ?? '';
        $accessToken = $cfg['tiktokAccessToken'] ?? '';
        if (!$pixelId || !$accessToken) return;

        $eventMap = [
            'Purchase' => 'CompletePayment',
            'PageView' => 'Pageview',
            'ViewContent' => 'ViewContent',
            'AddToCart' => 'AddToCart',
            'InitiateCheckout' => 'InitiateCheckout',
        ];

        $userData = $payload['user_data'];
        $ttUser = [
            'ip' => trustedClientIp(),
            'user_agent' => $userData['client_user_agent'] ?? '',
        ];
        // Opaque click token, sent as-is: hashing it would break attribution.
        if (!empty($userData['ttclid'])) $ttUser['ttclid'] = $userData['ttclid'];
        if (!empty($userData['em'])) $ttUser['email'] = is_array($userData['em']) ? $userData['em'][0] : $userData['em'];
        if (!empty($userData['ph'])) $ttUser['phone'] = is_array($userData['ph']) ? $userData['ph'][0] : $userData['ph'];
        if (!empty($userData['external_id'])) $ttUser['external_id'] = $userData['external_id'];

        $properties = [];
        $cd = $payload['custom_data'] ?? [];
        if (isset($cd['value'])) $properties['value'] = (float)$cd['value'];
        if (isset($cd['currency'])) $properties['currency'] = $cd['currency'];
        if (!empty($cd['contents'])) {
            $properties['contents'] = array_map(function($c) {
                return [
                    'content_id' => $c['id'] ?? '',
                    'content_type' => 'product',
                    'quantity' => $c['quantity'] ?? 1,
                    'price' => $c['item_price'] ?? 0,
                ];
            }, $cd['contents']);
        }
        if (!empty($cd['order_id'])) $properties['order_id'] = $cd['order_id'];

        $rawEvent = $payload['event_name'];
        $event = [
            'event' => $eventMap[$rawEvent] ?? $rawEvent,
            'event_id' => $payload['event_id'],
            'timestamp' => date('c', $payload['event_time']),
            'context' => [
                'user' => $ttUser,
                'page' => ['url' => $payload['page_url'] ?? ''],
                'ip' => $ttUser['ip'],
                'user_agent' => $ttUser['user_agent'],
            ],
            'properties' => $properties,
        ];

        $url = "https://business-api.tiktok.com/open_api/v1.3/event/track/";
        $body = json_encode(['pixel_code' => $pixelId, 'event' => [$event]]);

        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_HTTPHEADER => [
                'Content-Type: application/json',
                'Access-Token: ' . $accessToken,
            ],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 5,
            CURLOPT_SSL_VERIFYPEER => true,
        ]);
        $response = curl_exec($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if (function_exists('serverLog') && ($httpCode < 200 || $httpCode >= 300)) {
            serverLog("TikTok CAPI failed: HTTP $httpCode, response: $response", 'ERROR');
        }
    } catch (Exception $e) {
        if (function_exists('serverLog')) {
            serverLog("TikTok CAPI exception: " . $e->getMessage(), 'ERROR');
        }
    }
}
