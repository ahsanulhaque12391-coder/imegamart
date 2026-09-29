<?php
/**
 * bKash Execute Payment API
 * POST: {paymentID}
 * Executes the payment after customer approval and applies it to its order
 * only if bKash reports a completed payment for exactly the order's total.
 * PHP 7.4 compatible
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/token.php';
require_once __DIR__ . '/../utils/bkash_binding.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    bkashJsonResponse(array('success' => false, 'error' => 'Method not allowed'), 405);
}

$input = json_decode(file_get_contents('php://input'), true);
if (!is_array($input)) {
    $input = array();
}

$paymentID = isset($input['paymentID']) ? (string) $input['paymentID'] : '';
if ($paymentID === '' && isset($_GET['paymentID'])) {
    $paymentID = (string) $_GET['paymentID'];
}
if ($paymentID === '' || !preg_match('/^[A-Za-z0-9]{1,100}$/', $paymentID)) {
    bkashJsonResponse(array('success' => false, 'error' => 'Invalid or missing paymentID'), 400);
}

$credentials = getBkashCredentials();
if (!$credentials) {
    bkashJsonResponse(array('success' => false, 'error' => 'bKash not configured'), 400);
}

try {
    $token = grantBkashToken($credentials);
    $pdo = getDB();

    $response = bkashCurlPost($credentials['base_url'] . '/tokenized/checkout/execute', json_encode(array('paymentID' => $paymentID)), array(
        'Content-Type: application/json',
        'Accept: application/json',
        'Authorization: ' . $token,
        'X-APP-Key: ' . $credentials['app_key'],
    ));

    $result = bkashFinalize($pdo, $paymentID, is_array($response) ? $response : array());
    if ($result['ok']) {
        bkashJsonResponse(array('success' => true, 'data' => $response, 'orderId' => $result['orderId'], 'eventId' => $result['eventId']));
    }
    bkashJsonResponse(array('success' => false, 'error' => bkashFinalizeMessage($result['status']), 'code' => $result['status'], 'orderId' => $result['orderId']), 400);
} catch (Exception $e) {
    serverLog('bKash execute error: ' . $e->getMessage(), 'ERROR');
    bkashJsonResponse(array('success' => false, 'error' => 'পেমেন্ট যাচাই করা যায়নি। আমাদের সাথে যোগাযোগ করুন।'), 500);
}
