<?php
/**
 * Server-side tracking helper — fires CAPI events from PHP.
 * Used after order creation and bKash callback to guarantee conversion tracking
 * even if the browser closes before frontend pixel fires.
 */

require_once __DIR__ . '/client_ip.php';
require_once __DIR__ . '/areas.php';
require_once __DIR__ . '/purchase_events.php';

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
 * Normalize BD phone number: strip leading 88/+88, re-add 88
 */
function normalizePhoneForTracking($raw) {
    if (!$raw) return '';
    $digits = preg_replace('/[^0-9]/', '', $raw);
    while (strlen($digits) > 11 && substr($digits, 0, 2) === '88') {
        $digits = substr($digits, 2);
    }
    // "1712345678" (leading 0 dropped) is the same number as 01712345678.
    if (strlen($digits) === 10 && $digits[0] === '1') $digits = '0' . $digits;
    return '88' . $digits;
}

/** The shop's own numbers. They appear as "customer phone" on test orders and
 *  must never be sent as a customer match key, or Meta/TikTok learn the shop
 *  itself as the buyer (duplicate-phone diagnostic, 2026-12-21). */
const SHOP_TRACKING_PHONES = ['8801775242690', '8801318736644'];

function trackingIsShopPhone($raw): bool
{
    $normalized = normalizePhoneForTracking((string) $raw);
    return $normalized !== '' && in_array($normalized, SHOP_TRACKING_PHONES, true);
}

/** True when a pre-hashed phone (Meta digits-only, or TikTok +E.164) is the shop's. */
function trackingIsShopPhoneHash(string $hash): bool
{
    foreach (SHOP_TRACKING_PHONES as $phone) {
        if (hash_equals(hash('sha256', $phone), $hash) || hash_equals(hash('sha256', '+' . $phone), $hash)) {
            return true;
        }
    }
    return false;
}

/** The shop's own mailboxes. Any @immbd.com address is the shop, not a
 *  customer: test orders and Meta AAM scraping the footer put it on events,
 *  which is the duplicate-email diagnostic (96% of PageView, 2026-12-22). */
const SHOP_TRACKING_EMAILS = ['hello@immbd.com', 'support@immbd.com', 'order@immbd.com', 'info@immbd.com'];

function trackingIsShopEmail($raw): bool
{
    $email = strtolower(trim((string) $raw));
    return $email !== '' && (str_ends_with($email, '@immbd.com') || in_array($email, SHOP_TRACKING_EMAILS, true));
}

function trackingIsShopEmailHash(string $hash): bool
{
    foreach (SHOP_TRACKING_EMAILS as $email) {
        if (hash_equals(hash('sha256', $email), $hash)) return true;
    }
    return false;
}

/** A plausible customer email, or '' — anonymous/shop/invalid sends no em. */
function trackingCustomerEmail($raw): string
{
    $email = strtolower(trim((string) $raw));
    if ($email === '' || trackingIsShopEmail($email)) return '';
    return filter_var($email, FILTER_VALIDATE_EMAIL) ? $email : '';
}

/**
 * Hashed match keys (ph, fn, ln, ct, em) from the most recent order placed in
 * the browser with this _imm_uid visitor id, or [] for a visitor who never ordered.
 * shortcut: purchase_context.visitor_id has no index; add one if it grows past ~100k rows.
 */
function trackingKnownCustomer(PDO $pdo, string $visitorId): array
{
    // Only a real first-party visitor id may unlock a customer's match keys;
    // a blank/shared id would hand one buyer's em/ph to every visitor.
    if (!preg_match('/^[A-Za-z0-9._-]{8,64}$/', $visitorId)) return [];
    try {
        $stmt = $pdo->prepare(
            "SELECT o.*
               FROM purchase_context c JOIN orders o ON o.order_id = c.order_id
              WHERE c.visitor_id = ? AND NOT " . ORDER_TEST_SQL . " AND LOWER(COALESCE(o.status,'')) NOT IN ('cancelled','rejected','blocked','failed','refunded','test') ORDER BY c.created_at DESC LIMIT 1"
        );
        $stmt->execute([$visitorId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
    } catch (Throwable $e) {
        return []; // context table not created yet
    }
    if (!$row) {
        return [];
    }
    $keys = [];
    $phone = normalizePhoneForTracking((string) $row['customer_phone']);
    if ($phone !== '' && !trackingIsShopPhone($row['customer_phone'])) { $keys['ph'] = hash('sha256', $phone); $keys['ph_tt'] = hash('sha256', '+' . $phone); }
    $parts = preg_split('/\s+/', trim((string) $row['customer_name'])) ?: [];
    if (($parts[0] ?? '') !== '') $keys['fn'] = hash('sha256', mb_strtolower($parts[0]));
    if (count($parts) > 1) $keys['ln'] = hash('sha256', mb_strtolower(implode(' ', array_slice($parts, 1))));
    $city = trackingCityKey((string) $row['district']);
    if ($city !== '') $keys['ct'] = hash('sha256', $city);
    $email = trackingCustomerEmail($row['customer_email'] ?? '');
    if ($email !== '') $keys['em'] = hash('sha256', $email);
    return $keys;
}

/**
 * Build a standardized tracking payload
 */
function buildTrackingPayload($eventName, $eventId, $orderData) {
    $phone = normalizePhoneForTracking($orderData['customer_phone'] ?? '');
    $email = trackingCustomerEmail($orderData['customer_email'] ?? '');
    $name = trim($orderData['customer_name'] ?? '');
    $district = trackingCityKey((string) ($orderData['district'] ?? ''));

    // A Purchase sent from the admin's confirmation carries the CUSTOMER's
    // stored browser details. With no stored context the fields are omitted:
    // the request's own IP/UA would be the admin's, a wrong device signal.
    $userData = ['country' => hash('sha256', 'bd')]; // Meta wants it hashed, lowercase ISO code
    if (!empty($orderData['user_agent'])) $userData['client_user_agent'] = (string) $orderData['user_agent'];
    if (!empty($orderData['client_ip'])) $userData['client_ip_address'] = (string) $orderData['client_ip'];
    // Same visitor id the browser events carry (track/facebook.php), so Meta
    // ties the server Purchase to that visitor's ViewContent/AddToCart.
    $visitor = (string) (($orderData['visitor_id'] ?? '') ?: ($_COOKIE['_imm_uid'] ?? ''));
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
    if ($phone && !trackingIsShopPhone($orderData['customer_phone'] ?? '')) $userData['ph'] = hash('sha256', $phone);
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
        'content_type' => 'product_group',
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
function fireToFacebookCAPI($payload, array $orderData = [], ?PDO $pdo = null) {
    try {
        $pdo = $pdo ?? getDB();
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'tracking_config'");
        $stmt->execute();
        $row = $stmt->fetch();
        if (!$row) return;

        $cfg = json_decode($row['setting_value'], true);
        $pixelId = $cfg['fbPixelId'] ?? '';
        $accessToken = $cfg['fbAccessToken'] ?? '';
        if (empty($cfg['fbPixelEnabled']) || !$pixelId || !$accessToken) return null;

        $userData = $payload['user_data'];
        // Wrap array fields for FB format
        foreach (['em', 'ph', 'fn', 'ln', 'ct', 'country', 'external_id'] as $k) {
            if (!empty($userData[$k])) $userData[$k] = [$userData[$k]];
        }
        unset($userData['ttclid']); // TikTok's token; Meta rejects unknown keys.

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
        return $httpCode >= 200 && $httpCode < 300;
    } catch (Exception $e) {
        if (function_exists('serverLog')) {
            serverLog("FB CAPI exception: " . $e->getMessage(), 'ERROR');
        }
        return false;
    }
}

/**
 * Send event to TikTok Events API directly
 */
function fireToTikTokCAPI($payload, array $orderData = [], ?PDO $pdo = null) {
    try {
        $pdo = $pdo ?? getDB();
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'tracking_config'");
        $stmt->execute();
        $row = $stmt->fetch();
        if (!$row) return;

        $cfg = json_decode($row['setting_value'], true);
        $pixelId = $cfg['tiktokPixelId'] ?? '';
        $accessToken = $cfg['tiktokAccessToken'] ?? '';
        if (empty($cfg['tiktokPixelEnabled']) || !$pixelId || !$accessToken) return null;

        $eventMap = [
            'Purchase' => 'Purchase', // this account's Events Manager lists Purchase, not CompletePayment
            'PageView' => 'Pageview',
            'ViewContent' => 'ViewContent',
            'AddToCart' => 'AddToCart',
            'InitiateCheckout' => 'InitiateCheckout',
        ];

        $userData = $payload['user_data'];
        $ttUser = [];
        if (!empty($userData['client_ip_address'])) $ttUser['ip'] = (string) $userData['client_ip_address'];
        if (!empty($userData['client_user_agent'])) $ttUser['user_agent'] = (string) $userData['client_user_agent'];
        // Opaque click/browser tokens, sent as-is: hashing them would break attribution.
        if (!empty($userData['ttclid'])) $ttUser['ttclid'] = $userData['ttclid'];
        if (!empty($orderData['ttp'])) $ttUser['ttp'] = (string) $orderData['ttp'];
        if (!empty($userData['em'])) $ttUser['email'] = is_array($userData['em']) ? $userData['em'][0] : $userData['em'];
        // TikTok hashes E.164 WITH the plus sign; the Meta hash in $userData['ph'] is digits only.
        $ttPhone = normalizePhoneForTracking($orderData['customer_phone'] ?? '');
        if ($ttPhone !== '' && !trackingIsShopPhone($orderData['customer_phone'] ?? '')) $ttUser['phone'] = hash('sha256', '+' . $ttPhone);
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

        if (!empty($properties['contents'])) $properties['content_type'] = 'product';
        $rawEvent = $payload['event_name'];
        // Events API v1.3 shape; the v1.2 body this used to send was rejected
        // (HTTP 400, code 40002), so no server Purchase ever reached TikTok.
        $event = [
            'event' => $eventMap[$rawEvent] ?? $rawEvent,
            'event_time' => (int) $payload['event_time'],
            'event_id' => (string) $payload['event_id'],
            'user' => $ttUser,
            'page' => ['url' => (string) ($payload['page_url'] ?? '')],
            'properties' => (object) $properties,
        ];

        $url = "https://business-api.tiktok.com/open_api/v1.3/event/track/";
        $body = json_encode(['event_source' => 'web', 'event_source_id' => $pixelId, 'data' => [$event]]);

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

        $decoded = json_decode((string) $response, true);
        $ok = $httpCode >= 200 && $httpCode < 300 && (int) ($decoded['code'] ?? 0) === 0;
        if (function_exists('serverLog') && !$ok) {
            serverLog("TikTok CAPI failed: HTTP $httpCode, response: " . substr((string) $response, 0, 300), 'ERROR');
        }
        return $ok;
    } catch (Exception $e) {
        if (function_exists('serverLog')) {
            serverLog("TikTok CAPI exception: " . $e->getMessage(), 'ERROR');
        }
        return false;
    }
}

/**
 * GA4 purchase through the Measurement Protocol. Needs the Measurement ID and
 * an API secret (GA4 Admin -> Data streams -> Measurement Protocol API secrets).
 * GA4 deduplicates on transaction_id, the order reference.
 */
function fireToGA4MP($payload, array $orderData = [], ?PDO $pdo = null) {
    try {
        $stmt = ($pdo ?? getDB())->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'tracking_config'");
        $stmt->execute();
        $cfg = json_decode((string) $stmt->fetchColumn(), true) ?: [];
        $measurementId = trim((string) ($cfg['ga4Id'] ?? ''));
        $secret = trim((string) ($cfg['ga4ApiSecret'] ?? ''));
        if (empty($cfg['ga4Enabled']) || $measurementId === '' || $secret === '') {
            serverLog('GA4 purchase skipped for order ' . ($orderData['order_id'] ?? '?') . ': GA4 toggle off or ga4Id/ga4ApiSecret not set in Admin -> Tracking', 'WARN');
            return null;
        }

        // The checkout browser's GA4 id joins this purchase to its session; an
        // order without one still counts, as a new user.
        $clientId = (string) ($orderData['ga_client_id'] ?? '');
        if ($clientId === '') {
            $clientId = sprintf('%u.%d', crc32((string) ($orderData['visitor_id'] ?? $payload['event_id'])), time());
        }
        $items = [];
        foreach ($orderData['items'] ?? [] as $item) {
            $items[] = [
                'item_id' => (string) ($item['product_id'] ?? $item['productId'] ?? ''),
                'item_name' => (string) ($item['product_name'] ?? $item['productName'] ?? ''),
                'price' => (float) ($item['price'] ?? 0),
                'quantity' => (int) ($item['quantity'] ?? 1),
            ];
        }
        $body = ['client_id' => $clientId, 'events' => [[
            'name' => 'purchase',
            'params' => [
                'transaction_id' => (string) ($orderData['order_id'] ?? ''),
                // GA4 value = order total the customer paid (goods - discount
                // + delivery), same as Meta/TikTok Purchase. Was items-only:
                // a ৳410 order reported ৳350. Shipping stays its own field.
                'value' => max(0, (float) ($orderData['total'] ?? ((float) ($orderData['items_value'] ?? 0) - (float) ($orderData['discount'] ?? 0) + (float) ($orderData['shipping'] ?? 0)))),
                'shipping' => (float) ($orderData['shipping'] ?? 0),
                'currency' => 'BDT',
                'items' => $items,
                'engagement_time_msec' => 1,
            ],
        ]]];
        // session_id + the checkout time put the purchase in the buyer's own
        // session (source/medium). GA4 accepts a past time up to 72 hours back.
        if (preg_match('/^\d{9,12}$/', (string) ($orderData['ga_session_id'] ?? ''))) {
            $body['events'][0]['params']['session_id'] = (string) $orderData['ga_session_id'];
            $age = time() - (int) ($orderData['created_ts'] ?? 0);
            if ($age >= 0 && $age < 71 * 3600) {
                $body['timestamp_micros'] = (int) $orderData['created_ts'] * 1000000;
            }
        }
        $body = json_encode($body);
        $ch = curl_init('https://www.google-analytics.com/mp/collect?measurement_id=' . rawurlencode($measurementId)
            . '&api_secret=' . rawurlencode($secret));
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 5,
        ]);
        curl_exec($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($httpCode < 200 || $httpCode >= 300) {
            serverLog("GA4 MP failed: HTTP $httpCode", 'ERROR');
        }
        return $httpCode >= 200 && $httpCode < 300;
    } catch (Exception $e) {
        serverLog('GA4 MP exception: ' . $e->getMessage(), 'ERROR');
        return false;
    }
}

/**
 * Send an order's Purchase once it is confirmed: by the admin after phoning the
 * customer, or by a verified online payment. Nothing is sent at checkout, so a
 * fake or never-confirmed order never reaches Meta, TikTok or GA4.
 *
 * Idempotent per platform (purchase_event_dispatch): confirming again, or a
 * payment verified after the confirmation, never sends a second Purchase. A
 * platform that is not configured yet is released, so it can be sent later.
 * Returns the event id, or '' when the order is not (yet) a purchase.
 */
function purchaseDispatchOrder(PDO $pdo, string $orderId, bool $allowTestOrder = false, string $actor = ''): array
{
    $result = ['event_id' => '', 'reason' => '', 'platforms' => []];
    $stmt = $pdo->prepare('SELECT * FROM orders WHERE order_id = ? LIMIT 1');
    $stmt->execute([$orderId]);
    $order = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$order) {
        $result['reason'] = 'order_not_found';
        serverLog("Purchase not sent: order=$orderId reason=order_not_found", 'WARN');
        return $result;
    }
    // A paid-but-unconfirmed order is still waiting for the admin's call.
    if (strtolower((string) $order['status']) === 'pending') {
        $result['reason'] = 'pending_confirmation';
        serverLog("Purchase not sent: order=$orderId reason=pending_confirmation", 'WARN');
        return $result;
    }
    $purchase = purchaseEventFor($pdo, $order, [
        'items_value' => (float) $order['subtotal'],
        'shipping' => (float) $order['delivery'],
        'discount' => (float) ($order['discount'] ?? 0),
        'order_total' => (float) $order['total'],
    ], $allowTestOrder);
    if ($purchase === null) {
        $result['reason'] = purchaseEligibility($order)['reason'];
        serverLog("Purchase not sent: order=$orderId reason=" . $result['reason']
            . ($allowTestOrder ? ' (test override requested by ' . ($actor !== '' ? $actor : 'admin') . ')' : ''), 'WARN');
        return $result;
    }
    $eventId = (string) $purchase['event_id'];
    $result['event_id'] = $eventId;
    $result['reason'] = (string) ($purchase['eligibility'] ?? '');

    $items = $pdo->prepare('SELECT product_id, product_name, quantity, price FROM order_items WHERE order_id = ?');
    $items->execute([(int) $order['id']]);
    $context = purchaseContext($pdo, $orderId);
    $data = [
        'order_id' => $orderId,
        'total' => (float) $order['total'],
        'items_value' => (float) $order['subtotal'],
        'shipping' => (float) $order['delivery'],
        'discount' => (float) ($order['discount'] ?? 0),
        'items' => $items->fetchAll(PDO::FETCH_ASSOC),
        'customer_name' => (string) $order['customer_name'],
        'customer_phone' => (string) $order['customer_phone'],
        'customer_email' => (string) ($order['customer_email'] ?? ''),
        'district' => (string) $order['district'],
        'fbclid' => (string) (($context['fbclid'] ?? '') ?: ($order['fbclid'] ?? '')),
        'ttclid' => (string) (($context['ttclid'] ?? '') ?: ($order['ttclid'] ?? '')),
    ];
    foreach (['fbc', 'fbp', 'ttp', 'client_ip', 'user_agent', 'visitor_id', 'ga_client_id', 'ga_session_id', 'created_ts'] as $field) {
        $data[$field] = (string) ($context[$field] ?? '');
    }
    $payload = buildTrackingPayload('Purchase', $eventId, $data);
    $before = purchaseDispatchStatuses($pdo, $orderId);

    foreach (['meta' => 'fireToFacebookCAPI', 'tiktok' => 'fireToTikTokCAPI', 'ga4' => 'fireToGA4MP'] as $platform => $send) {
        if (!purchaseClaimDispatch($pdo, $orderId, $platform, 'server')) {
            $status = $before[$platform]['status'] ?? 'sending';
            $result['platforms'][$platform] = $status === 'sent' ? 'already_sent' : $status;
            continue;
        }
        $sent = $send($payload, $data, $pdo);
        if ($sent === null) {
            // Not configured / toggle off: drop the claim so a later send can still happen.
            $pdo->prepare("DELETE FROM purchase_event_dispatch WHERE order_id = ? AND platform = ? AND source = 'server'")
                ->execute([$orderId, $platform]);
            $result['platforms'][$platform] = 'not_configured';
            serverLog("Purchase skipped: order=$orderId platform=$platform reason=not_configured_or_toggle_off", 'WARN');
        } elseif ($sent) {
            purchaseRecordDispatch($pdo, $orderId, $platform, 'sent', 'accepted', '', 'server');
            $result['platforms'][$platform] = 'sent';
        } else {
            purchaseRecordDispatch($pdo, $orderId, $platform, 'failed', 'http_error', '', 'server');
            // Release for a bounded retry: re-confirming or the admin button resends.
            purchaseReleaseDispatch($pdo, $orderId, $platform, 'server');
            $result['platforms'][$platform] = 'failed_retryable';
            serverLog("Purchase dispatch failed (retryable): order=$orderId platform=$platform", 'ERROR');
        }
    }
    serverLog("Purchase dispatch: order=$orderId, event_id=$eventId, reason=" . $result['reason']
        . ', platforms=' . json_encode($result['platforms'])
        . ($allowTestOrder ? ', test_override_by=' . ($actor !== '' ? $actor : 'admin') : ''));
    return $result;
}

function purchaseOnOrderConfirmed(PDO $pdo, string $orderId): string
{
    return purchaseDispatchOrder($pdo, $orderId)['event_id'];
}
