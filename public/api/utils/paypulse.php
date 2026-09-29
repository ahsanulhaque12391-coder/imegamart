<?php
/**
 * PayPulse automatic MFS verification.
 *
 * Dual-mode by design. The admin switch decides how NEW MFS payments are
 * verified; it never decides whether MFS is available at all. With the switch
 * off, checkout falls back to the manual transaction-id flow that already
 * exists, unchanged.
 *
 * Two rules hold everything together:
 *
 *  1. The verification method is decided SERVER-SIDE when the order is created
 *     and stored on the order (orders.payment_verification_method). A later
 *     change to the global switch never rewrites an existing order, so a
 *     payment that is already in flight always completes through the mechanism
 *     it started with.
 *
 *  2. A webhook is authorised by the ORDER, not by the global switch. Turning
 *     PayPulse off must not strand a customer who has already paid, so the
 *     webhook checks the order's own method.
 *
 * Secrets (pp_sk_*, whsec_) are read from the private .env and never leave the
 * server. No endpoint returns them, and the browser is never told anything
 * beyond whether automatic verification is on.
 *
 * Contract: https://randomwebfind.xyz/docs
 */

require_once __DIR__ . '/env.php';
require_once __DIR__ . '/logger.php';

const PAYPULSE_DEFAULT_BASE = 'https://randomwebfind.xyz';
/** Documented replay window for a signed webhook. */
const PAYPULSE_TOLERANCE_SECONDS = 300;
/** Values orders.payment_verification_method may hold. */
const PAYMENT_VERIFY_MANUAL = 'manual';
const PAYMENT_VERIFY_PAYPULSE = 'paypulse';

// ── Configuration ───────────────────────────────────────────────────────────

/**
 * Admin-controlled, database-backed. Read fresh on every call that matters:
 * the switch is an emergency kill switch and must take effect without a
 * deploy, a rebuild or a cache flush.
 */
function paypulseSettings(PDO $pdo): array
{
    $auto = false;
    $environment = 'test';
    try {
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'paypulse_settings' LIMIT 1");
        $stmt->execute();
        $saved = json_decode((string) $stmt->fetchColumn(), true);
        if (is_array($saved)) {
            $auto = !empty($saved['autoVerification']);
            $environment = ($saved['environment'] ?? '') === 'live' ? 'live' : 'test';
        }
    } catch (PDOException $e) {
        // Unreadable settings fail CLOSED to manual: manual always works, and a
        // half-configured automatic path must never take a customer's money.
        serverLog('PayPulse settings unreadable, falling back to manual: ' . $e->getMessage(), 'WARN');
    }
    return ['autoVerification' => $auto, 'environment' => $environment];
}

/** Server-only credentials. Never returned by any endpoint. */
function paypulseSecretKey(): string
{
    return trim((string) envGet('PAYPULSE_SECRET_KEY', ''));
}

function paypulseWebhookSecret(): string
{
    return trim((string) envGet('PAYPULSE_WEBHOOK_SECRET', ''));
}

function paypulseBaseUrl(): string
{
    $raw = trim((string) envGet('PAYPULSE_BASE_URL', ''));
    $base = $raw !== '' ? $raw : PAYPULSE_DEFAULT_BASE;
    return rtrim($base, '/');
}

/**
 * The mode this installation is allowed to transact in.
 *
 * Derived from the secret key prefix, not from the admin dropdown alone: a key
 * says what it really is, and a test key must never be able to settle a live
 * order. Both must agree or automatic verification is unavailable.
 */
function paypulseKeyMode(): string
{
    $key = paypulseSecretKey();
    if (strpos($key, 'pp_sk_live_') === 0) return 'live';
    if (strpos($key, 'pp_sk_test_') === 0) return 'test';
    return '';
}

/** Absolute origin for return/cancel URLs, from APP_URL — never a client Host header. */
function paypulseSiteOrigin(): string
{
    $app = trim((string) envGet('APP_URL', ''));
    if ($app === '' && defined('SITE_DOMAIN')) {
        $app = (string) SITE_DOMAIN;
    }
    return rtrim($app !== '' ? $app : 'https://immbd.com', '/');
}

/**
 * Whether a NEW MFS order should be verified automatically.
 *
 * Every condition must hold: the admin switch is on, a secret key exists, and
 * the key's own mode matches the configured environment. Anything missing
 * means manual — which is always a working checkout, never a dead end.
 */
function paypulseAvailableForNewOrders(PDO $pdo): bool
{
    $settings = paypulseSettings($pdo);
    if (!$settings['autoVerification']) {
        return false;
    }
    if (paypulseSecretKey() === '' || paypulseWebhookSecret() === '') {
        serverLog('PayPulse is switched on but credentials are missing; using manual verification', 'WARN');
        return false;
    }
    $keyMode = paypulseKeyMode();
    if ($keyMode === '' || $keyMode !== $settings['environment']) {
        serverLog('PayPulse key mode does not match the configured environment; using manual verification', 'WARN');
        return false;
    }
    return true;
}

/**
 * The verification method to record on a NEW order.
 *
 * COD is never a PayPulse concern; it keeps its existing flow untouched.
 */
function paypulseMethodForNewOrder(PDO $pdo, string $paymentMethod, bool $isBkashGateway): string
{
    if ($paymentMethod === 'cod' || $isBkashGateway) {
        return PAYMENT_VERIFY_MANUAL;
    }
    // config.php owns this list and every API entry point loads it first, but
    // this file must not fatal when it is pulled into a CLI script or a test
    // harness that has not. Falling back keeps the classification identical
    // instead of turning a missing constant into a 500 on checkout.
    $wallets = defined('WALLET_PAYMENT_METHODS') ? WALLET_PAYMENT_METHODS : ['bkash', 'nagad', 'rocket', 'upay'];
    if (!in_array($paymentMethod, $wallets, true)) {
        return PAYMENT_VERIFY_MANUAL;
    }
    return paypulseAvailableForNewOrders($pdo) ? PAYMENT_VERIFY_PAYPULSE : PAYMENT_VERIFY_MANUAL;
}

/**
 * How an order is actually verified.
 *
 * Orders created before this feature have NULL and are manual — reading them
 * must never crash or reclassify them as automatic.
 */
function paypulseOrderMethod(?string $stored): string
{
    return $stored === PAYMENT_VERIFY_PAYPULSE ? PAYMENT_VERIFY_PAYPULSE : PAYMENT_VERIFY_MANUAL;
}

// ── Session creation (server-side only) ─────────────────────────────────────

/**
 * Create a PayPulse checkout session for an order that is already stored.
 *
 * The amount comes from the order row — the figure order_pricing.php already
 * computed — so the amount PayPulse collects cannot drift from the amount the
 * order says. A client-supplied total is never used.
 *
 * @return array{ok:bool, sessionId?:string, checkoutUrl?:string, error?:string}
 */
function paypulseCreateSession(PDO $pdo, array $order): array
{
    $settings = paypulseSettings($pdo);
    $amountMinor = (int) round(((float) $order['total']) * 100);
    if ($amountMinor <= 0) {
        return ['ok' => false, 'error' => 'invalid_amount'];
    }

    $payload = [
        'orderRef' => (string) $order['order_id'],
        'amountMinor' => $amountMinor,
        'currency' => 'BDT',
        'returnUrl' => paypulseSiteOrigin() . '/order-confirmed?order=' . rawurlencode((string) $order['order_id']),
        'cancelUrl' => paypulseSiteOrigin() . '/checkout?payment=cancelled',
        'customerName' => (string) ($order['customer_name'] ?? ''),
        'customerPhone' => (string) ($order['customer_phone'] ?? ''),
        'metadata' => ['source' => 'immbd', 'mode' => $settings['environment']],
    ];

    $ch = curl_init(paypulseBaseUrl() . '/api/v1/sessions');
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 20,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_HTTPHEADER => [
            'Authorization: Bearer ' . paypulseSecretKey(),
            'Content-Type: application/json',
            // The order reference: a retry of the same order must never create
            // a second session the customer could pay into twice.
            'Idempotency-Key: ' . (string) $order['order_id'],
        ],
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE),
    ]);
    $body = curl_exec($ch);
    $errNo = curl_errno($ch);
    $http = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($errNo !== 0) {
        serverLog('PayPulse session transport error (' . $errNo . ')', 'ERROR');
        return ['ok' => false, 'error' => 'unreachable'];
    }
    $json = json_decode((string) $body, true);
    if ($http < 200 || $http >= 300 || !is_array($json) || empty($json['session']['sessionId'])) {
        serverLog('PayPulse session rejected with HTTP ' . $http, 'ERROR');
        return ['ok' => false, 'error' => 'rejected'];
    }

    $session = $json['session'];
    // The session must be for this order, this amount, this currency and the
    // mode we believe we are in. A mismatch here means we would be showing the
    // customer a payment that cannot settle our order.
    if ((string) ($session['orderRef'] ?? '') !== (string) $order['order_id']
        || (int) ($session['amountMinor'] ?? -1) !== $amountMinor
        || strtoupper((string) ($session['currency'] ?? 'BDT')) !== 'BDT'
        || (string) ($session['mode'] ?? '') !== $settings['environment']) {
        serverLog('PayPulse session did not match the order it was created for', 'ERROR');
        return ['ok' => false, 'error' => 'mismatch'];
    }

    paypulseRecordSession($pdo, (string) $order['order_id'], $session, $settings['environment'], $amountMinor);
    return [
        'ok' => true,
        'sessionId' => (string) $session['sessionId'],
        'checkoutUrl' => (string) ($session['checkoutUrl'] ?? ''),
    ];
}

function paypulseSchema(PDO $pdo): void
{
    $pdo->exec("CREATE TABLE IF NOT EXISTS paypulse_sessions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        order_id VARCHAR(50) NOT NULL,
        session_id VARCHAR(80) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'CREATED',
        mode VARCHAR(10) NOT NULL DEFAULT 'live',
        amount_minor BIGINT NOT NULL,
        currency VARCHAR(8) NOT NULL DEFAULT 'BDT',
        checkout_url TEXT DEFAULT NULL,
        expires_at DATETIME DEFAULT NULL,
        verified_at DATETIME DEFAULT NULL,
        provider VARCHAR(20) DEFAULT NULL,
        trx_id VARCHAR(64) DEFAULT NULL,
        sender VARCHAR(20) DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_paypulse_session (session_id),
        INDEX idx_paypulse_order (order_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    $pdo->exec("CREATE TABLE IF NOT EXISTS paypulse_events (
        event_id VARCHAR(80) NOT NULL,
        event_type VARCHAR(40) NOT NULL,
        session_id VARCHAR(80) DEFAULT NULL,
        order_id VARCHAR(50) DEFAULT NULL,
        received_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (event_id),
        INDEX idx_paypulse_event_order (order_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}

function paypulseRecordSession(PDO $pdo, string $orderId, array $session, string $mode, int $amountMinor): void
{
    paypulseSchema($pdo);
    $expires = null;
    if (!empty($session['expiresAt'])) {
        $ts = strtotime((string) $session['expiresAt']);
        $expires = $ts ? gmdate('Y-m-d H:i:s', $ts) : null;
    }
    $pdo->prepare(
        'INSERT INTO paypulse_sessions (order_id, session_id, status, mode, amount_minor, currency, checkout_url, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE status = VALUES(status), checkout_url = VALUES(checkout_url), expires_at = VALUES(expires_at)'
    )->execute([
        $orderId,
        (string) $session['sessionId'],
        (string) ($session['status'] ?? 'CREATED'),
        $mode,
        $amountMinor,
        'BDT',
        (string) ($session['checkoutUrl'] ?? ''),
        $expires,
    ]);
}

/** The live session for an order, or null. */
function paypulseSessionForOrder(PDO $pdo, string $orderId): ?array
{
    try {
        $stmt = $pdo->prepare('SELECT * FROM paypulse_sessions WHERE order_id = ? ORDER BY id DESC LIMIT 1');
        $stmt->execute([$orderId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row ?: null;
    } catch (PDOException $e) {
        return null;
    }
}

// ── Webhook verification ────────────────────────────────────────────────────

/**
 * Verify a signed webhook against the RAW body.
 *
 * The raw bytes are signed, so the body must never be decoded and re-encoded
 * before checking — that changes the bytes and every signature fails.
 * Comparison is hash_equals(): a timing-variable compare on an HMAC leaks the
 * signature one byte at a time.
 *
 * @return array{ok:bool, error?:string}
 */
function paypulseVerifySignature(string $rawBody, string $signatureHeader, ?int $now = null, ?string $secretOverride = null): array
{
    // $secretOverride exists so the test suite can verify this logic with a
    // known key: the harness deliberately prevents tests from loading real
    // credentials. Production callers never pass it and always use the
    // configured secret below.
    $secret = $secretOverride !== null ? $secretOverride : paypulseWebhookSecret();
    if ($secret === '') {
        return ['ok' => false, 'error' => 'no_webhook_secret'];
    }

    $timestamp = null;
    $provided = [];
    foreach (explode(',', $signatureHeader) as $part) {
        $piece = explode('=', trim($part), 2);
        if (count($piece) !== 2) {
            continue;
        }
        if ($piece[0] === 't') {
            $timestamp = $piece[1];
        } elseif ($piece[0] === 'v1') {
            $provided[] = $piece[1];
        }
    }
    if ($timestamp === null || !preg_match('/^\d{1,20}$/', $timestamp) || $provided === []) {
        return ['ok' => false, 'error' => 'malformed_signature'];
    }

    // A captured delivery replayed later must not settle an order.
    $now = $now ?? time();
    if (abs($now - (int) $timestamp) > PAYPULSE_TOLERANCE_SECONDS) {
        return ['ok' => false, 'error' => 'stale_timestamp'];
    }

    $expected = hash_hmac('sha256', $timestamp . '.' . $rawBody, $secret);
    foreach ($provided as $candidate) {
        if (hash_equals($expected, $candidate)) {
            return ['ok' => true];
        }
    }
    return ['ok' => false, 'error' => 'bad_signature'];
}

/**
 * Claim an event id exactly once.
 *
 * Returns false when this event has already been seen, so a redelivery is
 * acknowledged without repeating any business action. The uniqueness is
 * enforced by the primary key rather than by a read-then-write, so two
 * simultaneous deliveries cannot both win.
 */
function paypulseClaimEvent(PDO $pdo, string $eventId, string $eventType, ?string $sessionId, ?string $orderId): bool
{
    paypulseSchema($pdo);
    $stmt = $pdo->prepare(
        'INSERT IGNORE INTO paypulse_events (event_id, event_type, session_id, order_id) VALUES (?, ?, ?, ?)'
    );
    $stmt->execute([$eventId, $eventType, $sessionId, $orderId]);
    return $stmt->rowCount() === 1;
}
