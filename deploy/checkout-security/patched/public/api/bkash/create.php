<?php
/**
 * bKash Create Payment API
 * POST: Accepts {amount, order_id, callback_url}
 * Returns bkashURL for customer redirect
 * PHP 7.4 compatible
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/token.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    bkashJsonResponse(array('success' => false, 'error' => 'Method not allowed'), 405);
}

$input = json_decode(file_get_contents('php://input'), true);
if (!is_array($input)) {
    $input = array();
}

$amount = isset($input['amount']) ? floatval($input['amount']) : 0;
$orderId = isset($input['order_id']) ? substr(preg_replace('/[^A-Za-z0-9_-]/', '', $input['order_id']), 0, 50) : '';
$callbackURL = isset($input['callback_url']) ? filter_var($input['callback_url'], FILTER_SANITIZE_URL) : '';

// Validation
if ($amount <= 0 || $amount > 500000) {
    bkashJsonResponse(array('success' => false, 'error' => 'Invalid amount. Must be between 1 and 500000 BDT.'), 400);
}
if (empty($orderId)) {
    bkashJsonResponse(array('success' => false, 'error' => 'order_id is required'), 400);
}
if (empty($callbackURL) || !filter_var($callbackURL, FILTER_VALIDATE_URL)) {
    bkashJsonResponse(array('success' => false, 'error' => 'Valid callback_url is required'), 400);
}
// SECURITY (checkout hardening): bKash may only send the customer back to this
// site's own callback handler — not to an address the browser chose.
$callbackParts = parse_url($callbackURL);
$requestHost = strtolower(preg_replace('/:\d+$/', '', isset($_SERVER['HTTP_HOST']) ? (string) $_SERVER['HTTP_HOST'] : ''));
if (!is_array($callbackParts)
    || strtolower(isset($callbackParts['host']) ? $callbackParts['host'] : '') !== $requestHost
    || (isset($callbackParts['path']) ? $callbackParts['path'] : '') !== '/api/bkash/callback.php') {
    bkashJsonResponse(array('success' => false, 'error' => 'Invalid callback_url'), 400);
}

$credentials = getBkashCredentials();
if (!$credentials) {
    bkashJsonResponse(array('success' => false, 'error' => 'bKash কনফিগার করা হয়নি। অ্যাডমিন প্যানেলে bKash credentials সেট করুন।'), 400);
}

try {
    // Get token
    $token = grantBkashToken($credentials);

    // Create payment
    $url = $credentials['base_url'] . '/tokenized/checkout/create';
    $body = json_encode(array(
        'mode' => '0011',
        'payerReference' => ' ',
        'callbackURL' => $callbackURL,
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

    // Store payment record
    $pdo = getDB();
    $paymentId = isset($response['paymentID']) ? $response['paymentID'] : '';

    if ($paymentId) {
        try {
            $stmt = $pdo->prepare("INSERT INTO payment_transactions (order_id, payment_method, payment_id, amount, status) VALUES (?, 'bkash', ?, ?, 'initiated')");
            $stmt->execute(array($orderId, $paymentId, $amount));
        } catch (PDOException $e) {
            if (function_exists('serverLog')) {
                serverLog('Failed to store payment transaction: ' . $e->getMessage(), 'ERROR');
            }
        }
    }

    if (!empty($response['bkashURL'])) {
        bkashJsonResponse(array('success' => true, 'data' => $response));
    }

    // bKash returned error
    $errorMsg = isset($response['statusMessage']) ? $response['statusMessage'] : (isset($response['errorMessage']) ? $response['errorMessage'] : 'bKash payment creation failed');
    bkashJsonResponse(array('success' => false, 'error' => $errorMsg), 400);

} catch (Exception $e) {
    if (function_exists('serverLog')) {
        serverLog('bKash create payment error: ' . $e->getMessage(), 'ERROR');
    }
    bkashJsonResponse(array('success' => false, 'error' => $e->getMessage()), 500);
}
