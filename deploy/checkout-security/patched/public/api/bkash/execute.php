<?php
/**
 * bKash Execute Payment API
 * POST: Accepts {paymentID}
 * Executes payment after customer approval
 * Verifies amount matches order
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

$paymentID = isset($input['paymentID']) ? $input['paymentID'] : '';

// Also accept from GET (for callback redirect)
if (empty($paymentID) && isset($_GET['paymentID'])) {
    $paymentID = $_GET['paymentID'];
}

// Validate paymentID format
if (empty($paymentID) || !preg_match('/^[A-Za-z0-9]+$/', $paymentID)) {
    bkashJsonResponse(array('success' => false, 'error' => 'Invalid or missing paymentID'), 400);
}

$credentials = getBkashCredentials();
if (!$credentials) {
    bkashJsonResponse(array('success' => false, 'error' => 'bKash not configured'), 400);
}

try {
    $token = grantBkashToken($credentials);
    $pdo = getDB();

    // Execute payment via bKash API
    $url = $credentials['base_url'] . '/tokenized/checkout/execute';
    $body = json_encode(array('paymentID' => $paymentID));
    $headers = array(
        'Content-Type: application/json',
        'Accept: application/json',
        'Authorization: ' . $token,
        'X-APP-Key: ' . $credentials['app_key'],
    );

    $response = bkashCurlPost($url, $body, $headers);

    $statusCode = isset($response['statusCode']) ? $response['statusCode'] : '';
    $txnStatus = isset($response['transactionStatus']) ? $response['transactionStatus'] : '';
    $trxID = isset($response['trxID']) ? $response['trxID'] : '';
    $paidAmount = isset($response['amount']) ? floatval($response['amount']) : 0;
    $payerRef = isset($response['payerReference']) ? $response['payerReference'] : '';

    if ($statusCode === '0000' && $txnStatus === 'Completed') {
        // SECURITY: Verify payment amount matches stored order
        $stmt = $pdo->prepare("SELECT order_id, amount FROM payment_transactions WHERE payment_id = ?");
        $stmt->execute(array($paymentID));
        $txnRow = $stmt->fetch(PDO::FETCH_ASSOC);

        if ($txnRow) {
            $expectedAmount = floatval($txnRow['amount']);
            if ($expectedAmount > 0 && abs($expectedAmount - $paidAmount) > 1) {
                if (function_exists('serverLog')) {
                    serverLog("bKash AMOUNT MISMATCH: expected=$expectedAmount, paid=$paidAmount, paymentID=$paymentID", 'ERROR');
                }
                $pdo->prepare("UPDATE payment_transactions SET status = 'amount_mismatch', raw_response = ? WHERE payment_id = ?")
                    ->execute(array(json_encode($response), $paymentID));
                bkashJsonResponse(array('success' => false, 'error' => 'Payment amount mismatch. Security verification failed.'), 400);
            }

            // Update transaction record
            $pdo->prepare("UPDATE payment_transactions SET status = 'completed', trx_id = ?, amount = ?, payer_reference = ?, raw_response = ? WHERE payment_id = ?")
                ->execute(array($trxID, $paidAmount, $payerRef, json_encode($response), $paymentID));

            // SECURITY (checkout hardening): confirm an order only when it is an
            // unpaid, pending bKash order whose SERVER total equals — to the
            // paisa — what bKash collected. The session's order id and amount
            // were chosen by the browser, so a ৳1 payment used to confirm any
            // order id it named. Otherwise the order is left untouched.
            $orderId = $txnRow['order_id'];
            if ($orderId) {
                $confirm = $pdo->prepare("UPDATE orders SET payment_txn_id = ?, status = 'confirmed'
                    WHERE order_id = ? AND payment = 'bkash' AND status = 'pending'
                      AND (payment_txn_id IS NULL OR payment_txn_id = '' OR payment_txn_id = ?)
                      AND ROUND(total * 100) = ROUND(? * 100)");
                $confirm->execute(array($trxID, $orderId, $trxID, $paidAmount));
                if ($confirm->rowCount() === 0 && function_exists('serverLog')) {
                    serverLog("bKash execute: payment $paymentID (paid $paidAmount) did not match a pending bKash order $orderId — order left unchanged", 'WARN');
                }
            }
        }

        if (function_exists('serverLog')) {
            serverLog("bKash payment completed: $paymentID, TrxID: $trxID, Amount: $paidAmount");
        }

        bkashJsonResponse(array('success' => true, 'data' => $response));
    }

    // Payment failed
    $pdo->prepare("UPDATE payment_transactions SET status = 'failed', raw_response = ? WHERE payment_id = ?")
        ->execute(array(json_encode($response), $paymentID));

    $errorMsg = isset($response['statusMessage']) ? $response['statusMessage'] : 'Payment execution failed';
    bkashJsonResponse(array('success' => false, 'error' => $errorMsg, 'data' => $response), 400);

} catch (Exception $e) {
    if (function_exists('serverLog')) {
        serverLog('bKash execute error: ' . $e->getMessage(), 'ERROR');
    }
    bkashJsonResponse(array('success' => false, 'error' => $e->getMessage()), 500);
}
