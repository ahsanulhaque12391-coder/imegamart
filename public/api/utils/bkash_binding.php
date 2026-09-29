<?php
/**
 * bKash gateway payments bound to an authoritative order.
 *
 *   1. orders.php creates the order first (paymentMode=gateway): unpaid, with
 *      the server-computed total.
 *   2. create.php opens a bKash session for exactly that order and exactly that
 *      total. Whatever amount a browser sends is ignored.
 *   3. execute/callback mark the order paid only when bKash reports a
 *      completed payment for exactly that total and that invoice. Anything else
 *      is recorded for review and never confirms the order.
 *   4. A cancelled or failed payment cancels the unpaid order and returns its
 *      stock, so abandoned attempts do not pile up as reserved orders.
 *
 * Previously the browser chose the amount and the order id, and a completed
 * payment "confirmed" whatever order id the session was opened with — so a
 * ৳1 payment could confirm any order.
 */
require_once __DIR__ . '/order_workflow.php';
require_once __DIR__ . '/env.php';
require_once __DIR__ . '/phone.php';
require_once __DIR__ . '/purchase_events.php';
require_once __DIR__ . '/server_tracking.php';
require_once __DIR__ . '/../sms/SmsDispatcher.php';

function bkashGatewayEnabled(PDO $pdo): bool
{
    try {
        return (bool) $pdo->query("SELECT 1 FROM payment_settings WHERE gateway_name = 'bkash' AND is_enabled = 1 LIMIT 1")->fetchColumn();
    } catch (PDOException $e) {
        return false; // no settings table: the gateway was never configured
    }
}

/** Site origin for redirects, from APP_URL rather than a client-controlled Host header. */
function bkashFrontendBase(): string
{
    $base = rtrim((string) envGet('APP_URL', ''), '/');
    if ($base !== '') {
        return $base;
    }
    $https = !empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off';
    $host = preg_replace('/[^A-Za-z0-9.:\-]/', '', (string) ($_SERVER['HTTP_HOST'] ?? 'localhost'));
    return ($https ? 'https' : 'http') . '://' . $host;
}

/** Built here — a browser can no longer choose where bKash sends the customer back. */
function bkashCallbackUrl(): string
{
    return bkashFrontendBase() . '/api/bkash/callback.php';
}

/**
 * May a bKash payment session be opened for this order, and for how much?
 * @return array{ok:bool, code:string, error:string, order:array}
 */
function bkashBindOrder(PDO $pdo, string $orderId): array
{
    orderWorkflowSchema($pdo);
    $fail = static function (string $code, string $error): array {
        return ['ok' => false, 'code' => $code, 'error' => $error, 'order' => []];
    };
    $stmt = $pdo->prepare(
        "SELECT order_id, total, payment, payment_status, payment_txn_id, status, customer_phone
           FROM orders WHERE order_id = ? LIMIT 1"
    );
    $stmt->execute([$orderId]);
    $order = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$order) {
        return $fail('order_not_found', 'অর্ডারটি পাওয়া যায়নি।');
    }
    if ($order['payment'] !== 'bkash') {
        return $fail('not_bkash', 'এই অর্ডারটি bKash অনলাইন পেমেন্টের জন্য নয়।');
    }
    if ((string) ($order['payment_txn_id'] ?? '') !== '') {
        // A Send Money order already carries the customer's own TxnID.
        return $fail('manual_payment', 'এই অর্ডারের পেমেন্ট Send Money-র মাধ্যমে হয়েছে।');
    }
    if ($order['payment_status'] === 'paid') {
        return $fail('already_paid', 'এই অর্ডারের পেমেন্ট আগেই সম্পন্ন হয়েছে।');
    }
    if (in_array($order['status'], ['cancelled', 'returned'], true)) {
        return $fail('closed', 'এই অর্ডারটি বাতিল হয়েছে। নতুন করে অর্ডার করুন।');
    }
    if ((float) $order['total'] <= 0) {
        return $fail('no_amount', 'অর্ডারের মোট পরিমাণ সঠিক নয়।');
    }
    return ['ok' => true, 'code' => 'ok', 'error' => '', 'order' => $order];
}

function bkashTransactionsSchema(PDO $pdo): void
{
    $pdo->exec("CREATE TABLE IF NOT EXISTS payment_transactions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        order_id VARCHAR(50) NOT NULL,
        payment_method VARCHAR(30) NOT NULL,
        payment_id VARCHAR(100) DEFAULT NULL,
        trx_id VARCHAR(100) DEFAULT NULL,
        amount DECIMAL(10,2) DEFAULT 0,
        payer_reference VARCHAR(100) DEFAULT NULL,
        status VARCHAR(30) DEFAULT 'initiated',
        raw_response TEXT DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_order_id (order_id),
        INDEX idx_payment_id (payment_id),
        INDEX idx_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}

/** Remember which order, and which amount, a bKash payment session belongs to. */
function bkashRecordSession(PDO $pdo, string $orderId, string $paymentId, float $amount): void
{
    bkashTransactionsSchema($pdo);
    $existing = $pdo->prepare("SELECT id FROM payment_transactions WHERE payment_id = ? LIMIT 1");
    $existing->execute([$paymentId]);
    if ($existing->fetchColumn()) {
        $pdo->prepare("UPDATE payment_transactions SET order_id = ?, amount = ?, payment_method = 'bkash' WHERE payment_id = ?")
            ->execute([$orderId, $amount, $paymentId]);
        return;
    }
    $pdo->prepare("INSERT INTO payment_transactions (order_id, payment_method, payment_id, amount, status) VALUES (?, 'bkash', ?, ?, 'initiated')")
        ->execute([$orderId, $paymentId, $amount]);
}

/** Customer-facing wording for a finalize outcome. */
function bkashFinalizeMessage(string $status): string
{
    switch ($status) {
        case 'amount_mismatch':
        case 'invoice_mismatch':
            return 'পেমেন্টের পরিমাণ বা অর্ডার অর্ডারের সাথে মেলেনি, তাই অর্ডারটি নিশ্চিত করা হয়নি। টাকা কেটে থাকলে আমাদের সাথে যোগাযোগ করুন।';
        case 'duplicate_payment':
            return 'এই অর্ডারের পেমেন্ট আগেই হয়ে গেছে। দ্বিতীয় পেমেন্টটি ফেরতের জন্য আমাদের সাথে যোগাযোগ করুন।';
        case 'not_completed':
            return 'পেমেন্ট সম্পন্ন হয়নি। আবার চেষ্টা করুন।';
        default:
            return 'পেমেন্ট যাচাই করা যায়নি। আমাদের সাথে যোগাযোগ করুন।';
    }
}

/**
 * Apply bKash's execute response to the order it belongs to.
 *
 * @return array{ok:bool, status:string, orderId:string, eventId:string}
 *   status: paid | already_paid | amount_mismatch | invoice_mismatch |
 *           duplicate_payment | not_completed | unknown_payment | order_not_found
 */
function bkashFinalize(PDO $pdo, string $paymentId, array $response): array
{
    bkashTransactionsSchema($pdo);
    orderWorkflowSchema($pdo);
    $result = static function (bool $ok, string $status, string $orderId = '', string $eventId = ''): array {
        return ['ok' => $ok, 'status' => $status, 'orderId' => $orderId, 'eventId' => $eventId];
    };
    $raw = json_encode($response, JSON_UNESCAPED_UNICODE);
    $completed = (string) ($response['statusCode'] ?? '') === '0000'
        && (string) ($response['transactionStatus'] ?? '') === 'Completed';

    $txnStmt = $pdo->prepare("SELECT order_id FROM payment_transactions WHERE payment_id = ? ORDER BY id ASC LIMIT 1");
    $txnStmt->execute([$paymentId]);
    $sessionOrderId = $txnStmt->fetchColumn();

    if (!$completed) {
        $pdo->prepare("UPDATE payment_transactions SET status = 'failed', raw_response = ? WHERE payment_id = ?")
            ->execute([$raw, $paymentId]);
        return $result(false, 'not_completed', (string) $sessionOrderId);
    }
    if ($sessionOrderId === false) {
        serverLog("bKash finalize: completed payment $paymentId has no recorded session", 'ERROR');
        return $result(false, 'unknown_payment');
    }

    $paid = round((float) ($response['amount'] ?? 0), 2);
    $trxId = substr(preg_replace('/[^A-Za-z0-9]/', '', (string) ($response['trxID'] ?? '')), 0, 64);
    $invoice = (string) ($response['merchantInvoiceNumber'] ?? '');

    $pdo->beginTransaction();
    try {
        $orderStmt = $pdo->prepare(
            "SELECT id, order_id, total, subtotal, delivery, discount, payment, payment_status, payment_txn_id,
                    status, customer_name, customer_phone, district
               FROM orders WHERE order_id = ? FOR UPDATE"
        );
        $orderStmt->execute([$sessionOrderId]);
        $order = $orderStmt->fetch(PDO::FETCH_ASSOC);

        $problem = '';
        if (!$order) {
            $problem = 'order_not_found';
        } elseif ($invoice !== '' && $invoice !== $order['order_id']) {
            $problem = 'invoice_mismatch';
        } elseif ((int) round((float) $order['total'] * 100) !== (int) round($paid * 100)) {
            // Compared in whole paisa: as floats, 1210.01 − 1210 is 0.00999…,
            // which slipped under a ">= 0.01" check.
            $problem = 'amount_mismatch';
        } elseif ($order['payment_status'] === 'paid') {
            if ((string) $order['payment_txn_id'] === $trxId) {
                $pdo->commit();
                return $result(true, 'already_paid', $order['order_id']);
            }
            $problem = 'duplicate_payment';
        }

        if ($problem !== '') {
            $pdo->prepare("UPDATE payment_transactions SET status = ?, trx_id = ?, amount = ?, raw_response = ? WHERE payment_id = ?")
                ->execute([$problem, $trxId, $paid, $raw, $paymentId]);
            if ($order) {
                orderTimelineAdd($pdo, $order['order_id'], null, 'bKash', 'note', null, null,
                    'bKash payment not applied: ' . $problem,
                    sprintf('paid %.2f, order total %.2f, trxID %s, invoice %s', $paid, (float) $order['total'], $trxId, $invoice),
                    false);
            }
            $pdo->commit();
            serverLog("bKash finalize: $problem for payment $paymentId (paid $paid)", 'ERROR');
            return $result(false, $problem, $order ? $order['order_id'] : '');
        }

        $pdo->prepare("UPDATE payment_transactions SET status = 'completed', trx_id = ?, amount = ?, payer_reference = ?, raw_response = ? WHERE payment_id = ?")
            ->execute([$trxId, $paid, substr((string) ($response['payerReference'] ?? ''), 0, 100), $raw, $paymentId]);
        $pdo->prepare(
            "UPDATE orders
                SET payment_status = 'paid', paid_at = COALESCE(paid_at, NOW()), payment_txn_id = ?,
                    status = CASE WHEN status = 'pending' THEN 'confirmed' ELSE status END,
                    confirmed_at = CASE WHEN status = 'pending' THEN COALESCE(confirmed_at, NOW()) ELSE confirmed_at END,
                    row_version = row_version + 1
              WHERE id = ?"
        )->execute([$trxId, $order['id']]);
        orderTimelineAdd($pdo, $order['order_id'], null, 'bKash', 'payment', 'pending', 'paid',
            'bKash payment verified: TrxID ' . $trxId, '', true);
        $pdo->commit();
        // The verified payment moved a pending order to confirmed. Notify after
        // commit; Telegram can never roll back payment reconciliation.
        if ((string) $order['status'] === 'pending') {
            require_once __DIR__ . '/checkout_leads.php';
            telegramOrderConfirmed($pdo, (string) $order['order_id']);
        }
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        serverLog('bKash finalize failed: ' . $e->getMessage(), 'ERROR');
        return $result(false, 'error', (string) $sessionOrderId);
    }

    return $result(true, 'paid', $order['order_id'], bkashAfterPaid($pdo, $order));
}

/**
 * Side effects that belong to a verified payment: the order-received SMS and
 * the Purchase event (one backend identity, claimed once). Best effort — a
 * notification or tracking failure never undoes a verified payment.
 *
 * Shared by every mechanism that can confirm a payment (the bKash gateway and
 * PayPulse), so a verified payment produces exactly one SMS and one Purchase
 * event no matter which one confirmed it. Stock and coupon usage are NOT here:
 * those are applied once when the order is created, and repeating them on
 * payment would double-count both.
 */
function paymentAfterPaid(PDO $pdo, array $order, string $paymentMethod): string
{
    $eventId = '';
    try {
        $purchase = purchaseEventFor($pdo, [
            'order_id' => $order['order_id'],
            'status' => 'confirmed',
            'payment' => $paymentMethod,
            'payment_verified' => true,
        ], [
            'items_value' => (float) $order['subtotal'],
            'shipping' => (float) $order['delivery'],
            'discount' => (float) $order['discount'],
            'order_total' => (float) $order['total'],
        ]);
        if ($purchase !== null) {
            $eventId = (string) $purchase['event_id'];
            if (purchaseClaimDispatch($pdo, $order['order_id'], 'meta', 'server')) {
                $items = $pdo->prepare("SELECT product_id, product_name, quantity, price FROM order_items WHERE order_id = ?");
                $items->execute([$order['id']]);
                fireServerPurchaseEvent([
                    'order_id' => $order['order_id'],
                    'total' => (float) $order['total'],
                    'items' => $items->fetchAll(PDO::FETCH_ASSOC),
                    'customer_name' => $order['customer_name'],
                    'customer_phone' => $order['customer_phone'],
                    'district' => $order['district'],
                ], $eventId);
                purchaseRecordDispatch($pdo, $order['order_id'], 'meta', 'sent', 'accepted', '', 'server');
            }
        }
    } catch (Throwable $e) {
        serverLog('Purchase event failed after payment (non-critical): ' . $e->getMessage(), 'WARN');
    }

    try {
        $phone = bdPhoneCanonicalize((string) $order['customer_phone']);
        if ($phone['ok']) {
            $outboxId = smsEnqueue($pdo, $order['order_id'], SMS_EVENT_ORDER_RECEIVED, $phone['msisdn'],
                smsRenderOrderReceived($pdo, $order['order_id'], (float) $order['total']));
            smsDispatchNow($pdo, $outboxId);
        }
    } catch (Throwable $e) {
        serverLog('Order SMS skipped after payment: ' . $e->getMessage(), 'WARN');
    }
    return $eventId;
}

/** Back-compatible name kept for the bKash gateway's existing call sites. */
function bkashAfterPaid(PDO $pdo, array $order): string
{
    return paymentAfterPaid($pdo, $order, 'bkash');
}

/**
 * A cancelled or failed payment: cancel the unpaid gateway order it was for
 * and return the stock. Never touches a paid order or a Send Money order.
 */
function bkashAbandon(PDO $pdo, string $paymentId, string $reason): void
{
    bkashTransactionsSchema($pdo);
    orderWorkflowSchema($pdo);
    $txn = $pdo->prepare("SELECT order_id FROM payment_transactions WHERE payment_id = ? ORDER BY id ASC LIMIT 1");
    $txn->execute([$paymentId]);
    $orderId = $txn->fetchColumn();
    $pdo->prepare("UPDATE payment_transactions SET status = ? WHERE payment_id = ? AND status = 'initiated'")
        ->execute([$reason === 'cancelled' ? 'cancelled' : 'failed', $paymentId]);
    if ($orderId === false) {
        return;
    }

    $pdo->beginTransaction();
    try {
        $orderStmt = $pdo->prepare(
            "SELECT id, order_id FROM orders
              WHERE order_id = ? AND payment = 'bkash' AND payment_status = 'pending'
                AND (payment_txn_id IS NULL OR payment_txn_id = '') AND status = 'pending'
              FOR UPDATE"
        );
        $orderStmt->execute([$orderId]);
        $order = $orderStmt->fetch(PDO::FETCH_ASSOC);
        $completed = $pdo->prepare("SELECT COUNT(*) FROM payment_transactions WHERE order_id = ? AND status = 'completed'");
        $completed->execute([$orderId]);
        if (!$order || (int) $completed->fetchColumn() > 0) {
            $pdo->commit();
            return;
        }
        $items = $pdo->prepare("SELECT product_id, quantity FROM order_items WHERE order_id = ?");
        $items->execute([$order['id']]);
        $restore = $pdo->prepare("UPDATE products SET stock = stock + ? WHERE id = ?");
        foreach ($items->fetchAll(PDO::FETCH_ASSOC) as $item) {
            if ($item['product_id']) {
                $restore->execute([(int) $item['quantity'], (int) $item['product_id']]);
            }
        }
        $pdo->prepare("UPDATE orders SET status = 'cancelled', closed_at = COALESCE(closed_at, NOW()), row_version = row_version + 1 WHERE id = ?")
            ->execute([$order['id']]);
        orderTimelineAdd($pdo, $order['order_id'], null, 'bKash', 'fulfilment', 'received', 'cancelled',
            'bKash payment ' . ($reason === 'cancelled' ? 'cancelled by the customer' : 'failed') . '; stock returned', '', true);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        serverLog('bKash abandon failed: ' . $e->getMessage(), 'ERROR');
        return;
    }
    if (function_exists('cacheInvalidate')) {
        cacheInvalidate('products:');
    }
}
