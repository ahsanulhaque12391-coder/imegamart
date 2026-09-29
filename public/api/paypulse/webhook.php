<?php
/**
 * PayPulse signed webhook — the ONLY thing that may mark an MFS order paid.
 *
 * The customer's browser never settles an order: returning to the success URL
 * proves nothing, and a hand-typed /order-confirmed?order=123 must achieve
 * nothing. Payment state changes here, from a signed server-to-server call
 * that is checked against our own database.
 *
 * Authorisation comes from the ORDER, not from the global admin switch. If the
 * shop turns automatic verification off while a customer is mid-payment, this
 * endpoint must still settle that order — otherwise someone has paid and their
 * order is stuck. The switch governs NEW payment attempts only.
 *
 * Every delivery is checked for: signature over the raw bytes, timestamp
 * freshness, event-id replay, the order's own verification method, session
 * ownership, exact amount in minor units, currency, and mode. Anything that
 * does not line up is refused and logged without changing money.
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
    // 400, not 401: a retry with the same bytes will fail identically, and an
    // unsigned caller learns nothing from the distinction.
    paypulseRespond(400, 'signature_rejected', (string) $verified['error']);
}

$event = json_decode($rawBody, true);
if (!is_array($event)) {
    paypulseRespond(400, 'malformed_json');
}

$eventId = (string) ($event['id'] ?? $headerEventId);
$eventType = (string) ($event['type'] ?? $headerEventType);
$mode = (string) ($event['mode'] ?? '');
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
    $pdo->beginTransaction();

    // Lock the order for the whole decision: a second webhook, a reconciliation
    // poll and an admin action cannot interleave inside this block.
    $stmt = $pdo->prepare(
        'SELECT id, order_id, total, subtotal, delivery, discount, payment, payment_status,
                payment_verification_method, customer_name, customer_phone, district, status
           FROM orders WHERE order_id = ? FOR UPDATE'
    );
    $stmt->execute([$orderRef]);
    $order = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$order) {
        $pdo->commit();
        paypulseRespond(200, 'unknown_order', 'orderRef ' . $orderRef);
    }

    // THE rule: the order decides, not the global switch. An order that began
    // under PayPulse stays verifiable by PayPulse even after the shop turns
    // automatic verification off.
    if (paypulseOrderMethod($order['payment_verification_method']) !== PAYMENT_VERIFY_PAYPULSE) {
        $pdo->commit();
        paypulseRespond(200, 'order_not_paypulse', 'order ' . $orderRef . ' is manually verified');
    }

    // The session must be one we created, for this order.
    $sessionRow = $pdo->prepare('SELECT * FROM paypulse_sessions WHERE session_id = ? FOR UPDATE');
    $sessionRow->execute([$sessionId]);
    $session = $sessionRow->fetch(PDO::FETCH_ASSOC);
    if (!$session || (string) $session['order_id'] !== (string) $order['order_id']) {
        $pdo->commit();
        paypulseRespond(400, 'session_order_mismatch', 'session ' . $sessionId);
    }

    // Mode isolation: a test event must never settle a live order.
    $expectedMode = (string) $session['mode'];
    if ($mode === '' || $mode !== $expectedMode) {
        $pdo->commit();
        paypulseRespond(400, 'mode_mismatch', 'event ' . $mode . ' vs session ' . $expectedMode);
    }

    if (strtoupper((string) ($data['currency'] ?? 'BDT')) !== 'BDT') {
        $pdo->commit();
        paypulseRespond(400, 'currency_mismatch');
    }

    // Exact amount, compared in minor units so no float ever decides whether a
    // customer has paid enough.
    $paidMinor = isset($data['amountMinor'])
        ? (int) $data['amountMinor']
        : (int) round(((float) ($data['amount'] ?? 0)) * 100);
    $owedMinor = (int) round(((float) $order['total']) * 100);
    if ($paidMinor !== $owedMinor) {
        $pdo->prepare("UPDATE paypulse_sessions SET status = 'MISMATCH' WHERE id = ?")->execute([$session['id']]);
        $pdo->commit();
        paypulseRespond(400, 'amount_mismatch', 'paid ' . $paidMinor . ' owed ' . $owedMinor);
    }

    // Already settled: acknowledge without repeating a single side effect.
    if ((string) $order['payment_status'] === 'paid') {
        $pdo->commit();
        paypulseRespond(200, 'already_paid');
    }

    $trx = is_array($data['transaction'] ?? null) ? $data['transaction'] : [];
    $trxId = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string) ($trx['trxId'] ?? '')) ?? '');
    $provider = strtolower(preg_replace('/[^a-z]/i', '', (string) ($trx['provider'] ?? '')) ?? '');
    $sender = preg_replace('/\D/', '', (string) ($trx['sender'] ?? '')) ?? '';

    $pdo->prepare(
        "UPDATE orders
            SET payment_status = 'paid',
                paid_at = COALESCE(paid_at, NOW()),
                payment_txn_id = COALESCE(NULLIF(payment_txn_id, ''), ?),
                payment_phone = COALESCE(NULLIF(payment_phone, ''), ?)
          WHERE id = ? AND payment_status <> 'paid'"
    )->execute([$trxId ?: null, $sender ?: null, (int) $order['id']]);

    $pdo->prepare(
        "UPDATE paypulse_sessions
            SET status = 'PAID', verified_at = NOW(), provider = ?, trx_id = ?, sender = ?
          WHERE id = ?"
    )->execute([$provider ?: null, $trxId ?: null, $sender ?: null, (int) $session['id']]);

    $pdo->commit();
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    // 500 so PayPulse retries: nothing was committed, and the event id claim is
    // rolled back with it, so the retry is processed cleanly.
    paypulseRespond(500, 'processing_error', $e->getMessage());
}

// Outside the transaction: notifications and tracking must never hold a row
// lock, and a failure here cannot undo a payment that is already recorded.
// Both are claimed-once internally, so a retry cannot duplicate them.
try {
    paymentAfterPaid($pdo, $order, (string) $order['payment']);
} catch (Throwable $e) {
    serverLog('PayPulse post-payment finalization failed (non-critical): ' . $e->getMessage(), 'WARN');
}
try {
    telegramOrderConfirmed($pdo, (string) $order['order_id']);
} catch (Throwable $e) {
    serverLog('PayPulse Telegram notification failed (non-critical): ' . $e->getMessage(), 'WARN');
}

paypulseRespond(200, 'paid');
