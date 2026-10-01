<?php
/**
 * Authoritative payment state for one order, for the page the customer lands
 * on after paying.
 *
 * Returning from PayPulse proves nothing — the customer could type the URL. So
 * the success page asks this endpoint what actually happened, and renders what
 * the server says rather than what the URL implies.
 *
 * ACCESS: order reference AND the phone the order was placed with, the same
 * pair track-order.php already requires. An order id alone reveals nothing, so
 * incrementing ?order= cannot walk other people's orders. Rate limited on top.
 *
 * RECONCILIATION: when the order is still unpaid, this asks PayPulse directly
 * (server-side, with the secret key) what became of the session. The signed
 * webhook remains the primary path; this is the recovery path for when it is
 * delayed, so a customer who has paid is not left staring at "verifying".
 *
 * Returns only what the page needs to choose a message. No keys, no session
 * internals, no provider payloads, no error details from our side.
 */

require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/rate_limit.php';
require_once __DIR__ . '/../utils/paypulse.php';
require_once __DIR__ . '/../utils/order_workflow.php';
require_once __DIR__ . '/../utils/purchase_events.php';
require_once __DIR__ . '/../utils/bkash_binding.php';
require_once __DIR__ . '/../utils/checkout_leads.php';

header('Cache-Control: no-store');

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    jsonResponse(['success' => false, 'error' => 'Method not allowed'], 405);
}

// Polling is expected here, so the ceiling is higher than track-order's — but
// it is still a ceiling.
rateLimit('paypulse_status', 60, 60);

$orderRef = sanitize($_GET['order'] ?? '', 50);
$phone = preg_replace('/[^0-9]/', '', sanitize($_GET['phone'] ?? '', 20));

if ($orderRef === '' || !preg_match('/^01[3-9]\d{8}$/', (string) $phone)) {
    jsonResponse(['success' => false, 'error' => 'Invalid request'], 400);
}

$pdo = getDB();

// payment_verification_method arrived with PayPulse, so a database that has
// not run the migration yet does not have it. Selecting it blindly would 500
// the page a paying customer is looking at; without the column no order can be
// a PayPulse order anyway, so its absence simply means "manual".
$hasMethodCol = false;
try {
    $hasMethodCol = (bool) $pdo->query("SHOW COLUMNS FROM orders LIKE 'payment_verification_method'")->fetch();
} catch (PDOException $e) {
    $hasMethodCol = false;
}

// Both must match. This is the whole access control.
$stmt = $pdo->prepare(
    'SELECT id, order_id, total, payment, payment_status, status'
    . ($hasMethodCol ? ', payment_verification_method' : '')
    . ' FROM orders WHERE order_id = ? AND customer_phone = ? LIMIT 1'
);
$stmt->execute([$orderRef, $phone]);
$order = $stmt->fetch(PDO::FETCH_ASSOC);

if (!$order) {
    // Same answer whether the order does not exist or the phone is wrong, so
    // this cannot be used to discover which order references are real.
    jsonResponse(['success' => false, 'error' => 'Not found'], 404);
}

$method = paypulseOrderMethod($order['payment_verification_method'] ?? null);
$paymentStatus = (string) $order['payment_status'];

/** Everything the page is allowed to know. */
$respond = static function (array $order, string $paymentStatus, string $method, string $paymentState) : void {
    jsonResponse([
        'success' => true,
        'orderId' => (string) $order['order_id'],
        'orderStatus' => (string) $order['status'],
        'paymentStatus' => $paymentStatus,
        'verificationMethod' => $method,
        'paymentMethod' => (string) $order['payment'],
        'total' => (float) $order['total'],
        // One word for the page to switch on, so the UI never has to infer
        // meaning from internal status vocabulary.
        'state' => $paymentState,
    ]);
};

// Settled, or not a PayPulse order at all: answer from what we already hold.
if ($paymentStatus === 'paid') {
    $respond($order, $paymentStatus, $method, 'paid');
}
if ($method !== PAYMENT_VERIFY_PAYPULSE) {
    // A manual order is never "pending verification" in the PayPulse sense —
    // it is awaiting a human, which the normal order flow already explains.
    $respond($order, $paymentStatus, $method, 'manual');
}
if ($paymentStatus === 'failed') {
    $respond($order, $paymentStatus, $method, 'failed');
}

$session = paypulseSessionForOrder($pdo, (string) $order['order_id']);
if ($session === null) {
    // Marked PayPulse but no session was ever created. Nothing to reconcile.
    $respond($order, $paymentStatus, $method, 'pending');
}

// Only EXPIRED and CANCELLED are final in PayPulse's state machine. FAILED is
// NOT: a customer whose transaction id did not match may enter another one, and
// that same session can still reach PAID. Short-circuiting on a stored FAILED
// would freeze the page on "payment did not go through" for someone who then
// paid, and stop us ever reconciling it.
$sessionStatus = strtoupper((string) $session['status']);
if (in_array($sessionStatus, ['EXPIRED', 'CANCELLED'], true)) {
    $respond($order, $paymentStatus, $method, strtolower($sessionStatus));
}

// ── Reconciliation: ask PayPulse what really happened ──────────────────────
$remote = paypulseFetchSession((string) $session['session_id']);
if (empty($remote['ok'])) {
    // Could not reach them. "Pending" is the honest answer — never "failed",
    // which would tell someone who has paid that they have not.
    $respond($order, $paymentStatus, $method, 'pending');
}

$remoteStatus = (string) $remote['status'];
if ($remoteStatus === 'PAID') {
    try {
        $outcome = paypulseSettlePaid($pdo, (string) $order['order_id'], $remote['payment']);
        if (!empty($outcome['settled'])) {
            // Same once-only finalization the webhook uses; whichever path
            // arrives first wins and the other becomes a no-op.
            paypulseAfterSettled($pdo, $outcome['order']);
            $respond($outcome['order'], 'paid', $method, 'paid');
        }
        if (($outcome['result'] ?? '') === 'already_paid') {
            $respond($order, 'paid', $method, 'paid');
        }
        // Verified as paid at their end but refused at ours (amount, mode or
        // session mismatch). Never shown as paid; a human needs to look.
        serverLog('PayPulse reconcile refused for ' . $order['order_id'] . ': ' . (string) $outcome['result'], 'ERROR');
        $respond($order, $paymentStatus, $method, 'pending');
    } catch (Throwable $e) {
        serverLog('PayPulse reconcile failed for ' . $order['order_id'] . ': ' . $e->getMessage(), 'ERROR');
        $respond($order, $paymentStatus, $method, 'pending');
    }
}

if (in_array($remoteStatus, ['EXPIRED', 'CANCELLED', 'FAILED'], true)) {
    // Recorded either way, but only the two final states stop us asking again:
    // a FAILED session is re-checked on the next visit because it can still
    // become PAID.
    $pdo->prepare('UPDATE paypulse_sessions SET status = ? WHERE id = ?')
        ->execute([$remoteStatus, (int) $session['id']]);
    $respond($order, $paymentStatus, $method, strtolower($remoteStatus));
}

// CREATED or PENDING: the customer may still be paying.
$respond($order, $paymentStatus, $method, 'pending');
