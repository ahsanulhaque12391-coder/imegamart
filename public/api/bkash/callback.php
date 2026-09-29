<?php
/**
 * bKash Callback Handler
 * bKash redirects the customer here after approval/cancel. The payment is
 * executed server-side and applied to its order only if bKash reports a
 * completed payment for exactly the order's total; then the customer is sent
 * to the storefront result page. A cancelled or failed payment cancels the
 * unpaid order it was for and returns the stock.
 * PHP 7.4 compatible
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/token.php';
require_once __DIR__ . '/../utils/bkash_binding.php';

$paymentID = isset($_GET['paymentID']) ? (string) $_GET['paymentID'] : (isset($_POST['paymentID']) ? (string) $_POST['paymentID'] : '');
$status = isset($_GET['status']) ? (string) $_GET['status'] : (isset($_POST['status']) ? (string) $_POST['status'] : '');
$validId = $paymentID !== '' && preg_match('/^[A-Za-z0-9]{1,100}$/', $paymentID);

/** Send the customer to the storefront result page with only known, safe values. */
function bkashRedirect(array $query): void
{
    header('Location: ' . bkashFrontendBase() . '/bkash/callback?' . http_build_query($query));
    exit;
}

$pdo = getDB();

if ($status === 'cancel') {
    if ($validId) {
        bkashAbandon($pdo, $paymentID, 'cancelled');
    }
    bkashRedirect(array('status' => 'cancel', 'paymentID' => $validId ? $paymentID : ''));
}

if ($status === 'failure' || !$validId) {
    if ($validId) {
        bkashAbandon($pdo, $paymentID, 'failed');
    }
    bkashRedirect(array('status' => 'failure', 'paymentID' => $validId ? $paymentID : ''));
}

$credentials = getBkashCredentials();
if (!$credentials) {
    bkashRedirect(array('status' => 'failure', 'paymentID' => $paymentID, 'error' => 'not_configured'));
}

try {
    $token = grantBkashToken($credentials);
    $response = bkashCurlPost($credentials['base_url'] . '/tokenized/checkout/execute', json_encode(array('paymentID' => $paymentID)), array(
        'Content-Type: application/json',
        'Accept: application/json',
        'Authorization: ' . $token,
        'X-APP-Key: ' . $credentials['app_key'],
    ));

    $result = bkashFinalize($pdo, $paymentID, is_array($response) ? $response : array());
    if ($result['ok']) {
        bkashRedirect(array(
            'status' => 'success',
            'paymentID' => $paymentID,
            'trxID' => isset($response['trxID']) ? preg_replace('/[^A-Za-z0-9]/', '', (string) $response['trxID']) : '',
            'orderId' => $result['orderId'],
            'eventId' => $result['eventId'],
        ));
    }
    if ($result['status'] === 'not_completed') {
        bkashAbandon($pdo, $paymentID, 'failed');
    }
    bkashRedirect(array('status' => 'failure', 'paymentID' => $paymentID, 'error' => $result['status'], 'orderId' => $result['orderId']));
} catch (Exception $e) {
    serverLog('bKash callback exception: ' . $e->getMessage(), 'ERROR');
    bkashRedirect(array('status' => 'failure', 'paymentID' => $paymentID, 'error' => 'server_error'));
}
