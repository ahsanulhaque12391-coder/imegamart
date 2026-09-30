<?php
/**
 * PayPulse signed webhook — the primary way an MFS order becomes paid.
 *
 * The customer's browser never settles an order: returning to the success URL
 * proves nothing, and a hand-typed /order-confirmed?order=123 must achieve
 * nothing. Payment state changes here, from a signed server-to-server call
 * checked against our own database, or through the reconciliation poll, which
 * reads the same facts straight from PayPulse with our secret key.
 *
 * Authorisation comes from the ORDER, not the global admin switch. If the shop
 * turns automatic verification off mid-payment, this endpoint must still settle
 * that order — otherwise someone has paid and their order is stuck. The switch
 * governs NEW payment attempts only. That rule lives in paypulseSettlePaid(),
 * shared with reconciliation so the two can never drift apart.
 */

require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../utils/paypulse.php';
require_once __DIR__ . '/../utils/order_workflow.php';
require_once __DIR__ . '/../utils/purchase_events.php';
require_once __DIR__ . '/../utils/bkash_binding.php';   // paymentAfterPaid()
require_once __DIR__ . '/../utils/checkout_leads.php';  // telegramOrderConfirmed()

header('Cache-Control: no-store');

/** PayPulse retries on a non-2xx. Only answer non-2xx when a retry could help. */
function paypulseRespond(int $status, string $result, string $detail = ''): void
{
    if ($detail !== '') {
        serverLog('PayPulse webhook ' . $result . ': ' . $detail, $status >= 500 ? 'ERROR' : 'WARNING');
    }
    http_response_code($status);
    header('Content-Type: application/json');
    echo json_encode(['received' => $status < 300, 'result' => $result]);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    paypulseRespond(405, 'method_not_allowed');
}

// The signature covers these exact bytes. Decoding and re-encoding the JSON
// changes them, so the raw body is read once and reused for verification.
$rawBody = file_get_contents('php://input');
if (!is_string($rawBody) || $rawBody === '' || strlen($rawBody) > 65536) {
    paypulseRespond(400, 'empty_or_oversized_body');
}

$signature = (string) ($_SERVER['HTTP_PAYPULSE_SIGNATURE'] ?? '');
$headerEventId = (string) ($_SERVER['HTTP_PAYPULSE_EVENT_ID'] ?? '');
$headerEventType = (string) ($_SERVER['HTTP_PAYPULSE_EVENT_TYPE'] ?? '');

$verified = paypulseVerifySignature($rawBody, $signature);
if (!$verified['ok']) {
    // 400, not 401: a retry with the same bytes fails identically, and an
    // unsigned caller learns nothing from the distinction.
    paypulseRespond(400, 'signature_rejected', (string) $verified['error']);
}

$event = json_decode($rawBody, true);
if (!is_array($event)) {
    paypulseRespond(400, 'malformed_json');
}

$eventId = (string) ($event['id'] ?? $headerEventId);
$eventType = (string) ($event['type'] ?? $headerEventType);
$data = is_array($event['data'] ?? null) ? $event['data'] : [];
$sessionId = (string) ($data['sessionId'] ?? '');
$orderRef = (string) ($data['orderRef'] ?? '');

if ($eventId === '' || $eventType === '' || $sessionId === '' || $orderRef === '') {
    paypulseRespond(400, 'missing_fields');
}
// A body that disagrees with its own signed headers is not trustworthy.
if ($headerEventId !== '' && !hash_equals($headerEventId, $eventId)) {
    paypulseRespond(400, 'event_id_mismatch');
}

$pdo = getDB();
paypulseSchema($pdo);

// Replay protection ahead of any business logic, enforced by a primary key so
// two simultaneous deliveries cannot both proceed. A repeat is a success:
// PayPulse has delivered it, and we must not ask for it again.
if (!paypulseClaimEvent($pdo, $eventId, $eventType, $sessionId, $orderRef)) {
    paypulseRespond(200, 'duplicate_ignored');
}

// Only a success event moves money. Everything else is acknowledged and
// recorded so PayPulse stops retrying, but changes nothing.
if ($eventType !== 'payment.succeeded') {
    paypulseRespond(200, 'ignored_event_type');
}

try {
    $outcome = paypulseSettlePaid($pdo, $orderRef, [
        'sessionId' => $sessionId,
        'mode' => (string) ($event['mode'] ?? ''),
        'currency' => (string) ($data['currency'] ?? 'BDT'),
        'amountMinor' => isset($data['amountMinor'])
            ? (int) $data['amountMinor']
            : (int) round(((float) ($data['amount'] ?? 0)) * 100),
        'transaction' => is_array($data['transaction'] ?? null) ? $data['transaction'] : [],
    ]);
} catch (Throwable $e) {
    // 500 so PayPulse retries: nothing was committed, and the event-id claim
    // rolls back with it, so the retry is processed cleanly.
    paypulseRespond(500, 'processing_error', $e->getMessage());
}

if (!empty($outcome['settled'])) {
    paypulseAfterSettled($pdo, $outcome['order']);
    paypulseRespond(200, 'paid');
}

// A payment we refused to apply. 200 for the states a retry cannot fix (the
// order is manual, already paid, or unknown); 400 where the payload genuinely
// disagrees with what we hold, so the mismatch is visible at their end too.
$retryPointless = ['already_paid', 'order_not_paypulse', 'unknown_order'];
paypulseRespond(
    in_array($outcome['result'], $retryPointless, true) ? 200 : 400,
    (string) $outcome['result'],
    'order ' . $orderRef
);
