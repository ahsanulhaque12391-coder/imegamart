<?php
/**
 * Automatic checkout-draft capture (no customer checkbox).
 *
 * POST application/json
 *   {action: 'save', name, phone, items: [{productId, variant, quantity}],
 *    source: 'cart'|'buy_now', mode: 'automatic', clientSeq}
 *   {action: 'clear_contact', clientSeq}   details became invalid/empty: forget them
 *   {action: 'discard', reason: 'cart_cleared'|'customer_discarded'}
 * A legacy client's `consent` field is ignored — it neither blocks capture nor
 * is recorded as consent — and its obsolete "consent_withdrawn" discard (the
 * removed checkbox) no longer deletes a current draft.
 *
 * The draft belongs to this browser session: a random secret in an httpOnly,
 * SameSite=Strict cookie. Only its hash is stored. An attempt id or a phone
 * number alone never grants access to a draft, and nothing about an existing
 * draft is ever returned. Failure here must never affect checkout.
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/rate_limit.php';
require_once __DIR__ . '/utils/cookies.php';
require_once __DIR__ . '/utils/telegram_schema.php';
require_once __DIR__ . '/utils/checkout_leads.php';

header('Cache-Control: no-store');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    jsonResponse(['success' => false, 'error' => 'Method not allowed'], 405);
}

// Cross-site protection: JSON only (forces a CORS preflight) and same origin.
if (stripos((string) ($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json') !== 0) {
    jsonResponse(['success' => false, 'error' => 'Unsupported content type'], 415);
}
$origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
if ($origin !== '') {
    $originHost = strtolower((string) parse_url($origin, PHP_URL_HOST)) . (parse_url($origin, PHP_URL_PORT) ? ':' . parse_url($origin, PHP_URL_PORT) : '');
    $allowed = [strtolower((string) ($_SERVER['HTTP_HOST'] ?? ''))];
    if (defined('SITE_DOMAIN') && SITE_DOMAIN !== '*') {
        $allowed[] = strtolower((string) parse_url(SITE_DOMAIN, PHP_URL_HOST));
    }
    if (!in_array($originHost, $allowed, true)) {
        jsonResponse(['success' => false, 'error' => 'Forbidden'], 403);
    }
}
$fetchSite = strtolower((string) ($_SERVER['HTTP_SEC_FETCH_SITE'] ?? ''));
if ($fetchSite !== '' && !in_array($fetchSite, ['same-origin', 'none'], true)) {
    jsonResponse(['success' => false, 'error' => 'Forbidden'], 403);
}

rateLimit('checkout_draft', 40, 600);

$pdo = getDB();
telegramSchemaEnsure($pdo);

if (!leadSettings($pdo)['captureEnabled']) {
    jsonResponse(['success' => true, 'saved' => false]);
}

$data = getInput();
$action = (string) ($data['action'] ?? 'save');

$secret = $_COOKIE[LEAD_OWNER_COOKIE] ?? '';
if (!is_string($secret) || !preg_match('/^[0-9a-f]{64}$/', $secret)) {
    // No draft exists for this browser yet. Only a save that actually stores an
    // eligible draft issues the session cookie (see below).
    if ($action !== 'save') {
        jsonResponse(['success' => true, 'saved' => false]);
    }
    $secret = bin2hex(random_bytes(32));
    $newSession = true;
}
$ownerHash = leadOwnerHash($secret);
$newSession = $newSession ?? false;
// Refresh the session cookie (httpOnly; lifetime = the retention window).
$issueCookie = static function () use ($pdo, $secret): void {
    setSessionCookie(LEAD_OWNER_COOKIE, $secret, 86400 * leadSettings($pdo)['retentionDays'], true);
};

try {
    if ($action === 'discard') {
        $issueCookie();
        leadDiscardOwned($pdo, $ownerHash, (string) ($data['reason'] ?? 'customer_discarded'));
        jsonResponse(['success' => true, 'saved' => false]);
    }
    if ($action === 'clear_contact') {
        $issueCookie();
        leadClearContact($pdo, $ownerHash, (int) ($data['clientSeq'] ?? 0));
        jsonResponse(['success' => true, 'saved' => false]);
    }
    $result = leadSaveDraft($pdo, $data, $ownerHash);
    // A browser without a draft gets a cookie only once something was stored:
    // incomplete or blocked details leave no session behind.
    if (!$newSession || $result['saved']) {
        $issueCookie();
    }
} catch (Throwable $e) {
    serverLog('Checkout draft save failed: ' . $e->getMessage(), 'WARN');
    jsonResponse(['success' => true, 'saved' => false]);
}

// One generic answer for incomplete, blocked and stale drafts: the response
// must not reveal blacklist membership or which rule matched.
jsonResponse(['success' => true, 'saved' => $result['saved'], 'attemptRef' => $result['saved'] ? $result['attemptRef'] : null]);
