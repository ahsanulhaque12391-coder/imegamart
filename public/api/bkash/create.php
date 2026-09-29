<?php
/**
 * bKash Create Payment — for an existing, unpaid bKash order.
 * POST {order_id} → bkashURL
 *
 * The amount is the order's server-computed total and the callback URL is
 * built on the server. Whatever amount or callback a browser sends is ignored:
 * both used to come from the client, so a customer could pay any amount.
 * PHP 7.4 compatible
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/../utils/order_guard.php';
require_once __DIR__ . '/../utils/bkash_binding.php';
// NOTE: token.php executes at include time and exits when bKash is not
// configured, so it is required further down — AFTER the order checks.

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    bkashJsonResponse(array('success' => false, 'error' => 'Method not allowed'), 405);
}

$input = json_decode(file_get_contents('php://input'), true);
if (!is_array($input)) {
    $input = array();
}

$orderId = isset($input['order_id']) ? substr(preg_replace('/[^A-Za-z0-9_-]/', '', (string) $input['order_id']), 0, 50) : '';
if ($orderId === '') {
    bkashJsonResponse(array('success' => false, 'error' => 'order_id is required'), 400);
}

$pdo = getDB();
$binding = bkashBindOrder($pdo, $orderId);
if (!$binding['ok']) {
    bkashJsonResponse(array('success' => false, 'error' => $binding['error'], 'code' => $binding['code']), 422);
}
$order = $binding['order'];
$amount = round((float) $order['total'], 2);
if (isset($input['amount']) && abs((float) $input['amount'] - $amount) >= 0.01) {
    serverLog(sprintf('bKash create: client amount %s ignored; order %s total is %.2f', (string) $input['amount'], $orderId, $amount), 'WARN');
}

// ── AUTHORITATIVE ORDER GATE, before any payment session is created ──
// Judged on the order's own phone number, not on anything the browser sends.
$gate = guardEvaluateOrder($pdo, array(
    'phone' => (string) $order['customer_phone'],
    'sessionId' => isset($input['session_id']) ? (string) $input['session_id'] : '',
));
if ($gate['decision'] !== GUARD_DECISION_ACCEPT) {
    $message = $gate['decision'] === GUARD_DECISION_INVALID
        ? bdPhoneFormatMessage()
        : bdPhoneSuspiciousMessage();
    bkashJsonResponse(array(
        'success' => false,
        'error'   => $message,
        'code'    => $gate['decision'] === GUARD_DECISION_INVALID ? 'invalid_phone' : 'phone_blocked',
        'field'   => 'phone',
    ), 422);
}

require_once __DIR__ . '/token.php';

$credentials = getBkashCredentials();
if (!$credentials) {
    bkashJsonResponse(array('success' => false, 'error' => 'bKash কনফিগার করা হয়নি। অ্যাডমিন প্যানেলে bKash credentials সেট করুন।'), 400);
}

try {
    $token = grantBkashToken($credentials);

    $url = $credentials['base_url'] . '/tokenized/checkout/create';
    $body = json_encode(array(
        'mode' => '0011',
        'payerReference' => ' ',
        'callbackURL' => bkashCallbackUrl(),
        'amount' => number_format($amount, 2, '.', ''),
        'currency' => 'BDT',
        'intent' => 'sale',
        'merchantInvoiceNumber' => $orderId,
    ));

    $headers = array(
        'Content-Type: application/json',
        'Accept: application/json',
        'Authorization: ' . $token,
        'X-APP-Key: ' . $credentials['app_key'],
    );

    $response = bkashCurlPost($url, $body, $headers);
    $paymentId = isset($response['paymentID']) ? (string) $response['paymentID'] : '';
    if ($paymentId !== '') {
        bkashRecordSession($pdo, $orderId, $paymentId, $amount);
    }

    if (!empty($response['bkashURL'])) {
        bkashJsonResponse(array('success' => true, 'data' => $response, 'amount' => $amount));
    }

    $errorMsg = isset($response['statusMessage']) ? $response['statusMessage'] : (isset($response['errorMessage']) ? $response['errorMessage'] : 'bKash payment creation failed');
    bkashJsonResponse(array('success' => false, 'error' => $errorMsg), 400);
} catch (Exception $e) {
    serverLog('bKash create payment error: ' . $e->getMessage(), 'ERROR');
    bkashJsonResponse(array('success' => false, 'error' => 'bKash পেমেন্ট শুরু করা যায়নি। একটু পরে আবার চেষ্টা করুন।'), 500);
}
