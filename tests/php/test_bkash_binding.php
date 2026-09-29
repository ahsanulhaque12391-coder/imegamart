<?php
/**
 * bKash gateway payments are bound to the authoritative order: a session can
 * only be opened for an unpaid bKash order at its server total, and an order
 * becomes paid only when bKash reports a completed payment for exactly that
 * total and invoice. Mock execute responses only — no network.
 */

$pdo = testDb();
if ($pdo === null) {
    T::group('bkash/db: SKIPPED (no test database available)');
    return;
}

require_once __DIR__ . '/../../public/api/utils/bkash_binding.php';

testResetSchema($pdo);
foreach (['order_timeline', 'payment_transactions', 'purchase_events', 'purchase_event_dispatch'] as $table) {
    $pdo->exec("DROP TABLE IF EXISTS `$table`");
}
orderWorkflowSchema($pdo);
bkashTransactionsSchema($pdo);
purchaseEventsSchema($pdo);

$pdo->exec("INSERT INTO products (id, name, price, stock) VALUES (1, 'Lamp', 1150, 7)");
$newOrder = static function (string $orderId, array $over = []) use ($pdo): int {
    $row = array_merge([
        'order_id' => $orderId, 'customer_name' => 'Test', 'customer_phone' => '01712845630', 'district' => 'ঢাকা',
        'address' => 'Road 1', 'subtotal' => 1150, 'delivery' => 60, 'discount' => 0, 'total' => 1210,
        'payment' => 'bkash', 'payment_txn_id' => null, 'status' => 'pending',
    ], $over);
    $pdo->prepare('INSERT INTO orders (' . implode(',', array_keys($row)) . ') VALUES (' . implode(',', array_fill(0, count($row), '?')) . ')')
        ->execute(array_values($row));
    $id = (int) $pdo->lastInsertId();
    $pdo->prepare('INSERT INTO order_items (order_id, product_id, product_name, quantity, price, total) VALUES (?, 1, ?, 2, 575, 1150)')
        ->execute([$id, 'Lamp']);
    return $id;
};
$order = static function (string $orderId) use ($pdo): array {
    $s = $pdo->prepare('SELECT * FROM orders WHERE order_id = ?');
    $s->execute([$orderId]);
    return $s->fetch(PDO::FETCH_ASSOC) ?: [];
};
$txnStatus = static function (string $paymentId) use ($pdo): string {
    $s = $pdo->prepare('SELECT status FROM payment_transactions WHERE payment_id = ?');
    $s->execute([$paymentId]);
    return (string) $s->fetchColumn();
};
$completed = static function (string $amount, string $trx, string $invoice): array {
    return ['statusCode' => '0000', 'transactionStatus' => 'Completed', 'amount' => $amount, 'trxID' => $trx, 'merchantInvoiceNumber' => $invoice];
};

T::group('bkash: a payment session can only be opened for an unpaid bKash order, at its own total');
$newOrder('BK1');
$b = bkashBindOrder($pdo, 'BK1');
T::same(true, $b['ok'], 'an unpaid bKash gateway order can be paid');
T::same(1210.0, (float) $b['order']['total'], 'the amount is the order’s server total');
$newOrder('COD1', ['payment' => 'cod']);
$newOrder('MAN1', ['payment_txn_id' => 'ABC123XYZ']);
$newOrder('PAID1', ['payment_status' => 'paid']);
$newOrder('CAN1', ['status' => 'cancelled']);
foreach (['NOPE' => 'order_not_found', 'COD1' => 'not_bkash', 'MAN1' => 'manual_payment', 'PAID1' => 'already_paid', 'CAN1' => 'closed'] as $id => $code) {
    T::same($code, bkashBindOrder($pdo, $id)['code'], "refused: $id ($code)");
}

T::group('bkash: exactly the order total marks it paid, once');
bkashRecordSession($pdo, 'BK1', 'PAY-OK', 1210.00);
$r = bkashFinalize($pdo, 'PAY-OK', $completed('1210.00', 'TRX1', 'BK1'));
T::same(['ok' => true, 'status' => 'paid'], ['ok' => $r['ok'], 'status' => $r['status']], 'the payment is applied');
$o = $order('BK1');
T::same('paid', $o['payment_status'], 'payment_status is paid');
T::same('TRX1', $o['payment_txn_id'], 'the bKash TrxID is recorded');
T::same('confirmed', $o['status'], 'a pending order becomes confirmed');
T::same(true, $o['paid_at'] !== null, 'paid_at is stamped');
T::same('completed', $txnStatus('PAY-OK'), 'the session is completed');
T::same(1, (int) $pdo->query("SELECT COUNT(*) FROM order_timeline WHERE order_id = 'BK1' AND dimension = 'payment' AND to_value = 'paid'")->fetchColumn(), 'the timeline records it');
T::same(1, (int) $pdo->query("SELECT COUNT(*) FROM purchase_events WHERE order_id = 'BK1'")->fetchColumn(), 'a verified bKash order becomes one Purchase');
T::same(1, (int) $pdo->query("SELECT COUNT(*) FROM sms_outbox WHERE order_id = 'BK1'")->fetchColumn(), 'the order-received SMS is queued only now');
$again = bkashFinalize($pdo, 'PAY-OK', $completed('1210.00', 'TRX1', 'BK1'));
T::same('already_paid', $again['status'], 'a replayed callback is recognised');
T::same(1, (int) $pdo->query("SELECT COUNT(*) FROM sms_outbox WHERE order_id = 'BK1'")->fetchColumn(), 'and sends nothing twice');
T::same(1, (int) $pdo->query("SELECT COUNT(*) FROM purchase_events WHERE order_id = 'BK1'")->fetchColumn(), 'or a second Purchase');

T::group('bkash: an underpayment never confirms the order');
$newOrder('BK2');
bkashRecordSession($pdo, 'BK2', 'PAY-LOW', 1210.00);
$r = bkashFinalize($pdo, 'PAY-LOW', $completed('1.00', 'TRX2', 'BK2'));
T::same(['ok' => false, 'status' => 'amount_mismatch'], ['ok' => $r['ok'], 'status' => $r['status']], 'a ৳1 payment is refused');
$o = $order('BK2');
T::same(['pending', 'pending', null], [$o['payment_status'], $o['status'], $o['payment_txn_id']], 'the order stays unpaid and unconfirmed');
T::same('amount_mismatch', $txnStatus('PAY-LOW'), 'the session is flagged for review');
T::same(0, (int) $pdo->query("SELECT COUNT(*) FROM purchase_events WHERE order_id = 'BK2'")->fetchColumn(), 'no Purchase event');
T::same(0, (int) $pdo->query("SELECT COUNT(*) FROM sms_outbox WHERE order_id = 'BK2'")->fetchColumn(), 'no customer message');
T::same('amount_mismatch', bkashFinalize($pdo, 'PAY-LOW', $completed('1210.01', 'TRX2', 'BK2'))['status'], 'one paisa over is not the total either');

T::group('bkash: a payment for a different invoice, a second payment and incomplete payments');
$newOrder('BK3');
bkashRecordSession($pdo, 'BK3', 'PAY-INV', 1210.00);
T::same('invoice_mismatch', bkashFinalize($pdo, 'PAY-INV', $completed('1210.00', 'TRX3', 'SOMEONE-ELSE'))['status'], 'an invoice for another order is refused');
T::same('pending', $order('BK3')['payment_status'], 'and applies nothing');
bkashRecordSession($pdo, 'BK1', 'PAY-DUP', 1210.00);
T::same('duplicate_payment', bkashFinalize($pdo, 'PAY-DUP', $completed('1210.00', 'TRX9', 'BK1'))['status'], 'a second payment for a paid order is flagged for refund');
T::same('TRX1', $order('BK1')['payment_txn_id'], 'the first payment stays on the order');
bkashRecordSession($pdo, 'BK3', 'PAY-FAIL', 1210.00);
$r = bkashFinalize($pdo, 'PAY-FAIL', ['statusCode' => '2062', 'transactionStatus' => 'Initiated']);
T::same('not_completed', $r['status'], 'an incomplete payment is not a payment');
T::same('failed', $txnStatus('PAY-FAIL'), 'and the session is marked failed');
T::same('unknown_payment', bkashFinalize($pdo, 'NEVER-OPENED', $completed('1210.00', 'TRX5', 'BK3'))['status'], 'a payment with no recorded session changes no order');

T::group('bkash: a cancelled payment cancels the unpaid order and returns its stock');
$pdo->exec('UPDATE products SET stock = 5 WHERE id = 1');
$newOrder('BK4');
bkashRecordSession($pdo, 'BK4', 'PAY-CAN', 1210.00);
bkashAbandon($pdo, 'PAY-CAN', 'cancelled');
T::same('cancelled', $order('BK4')['status'], 'the unpaid order is cancelled');
T::same(7, (int) $pdo->query('SELECT stock FROM products WHERE id = 1')->fetchColumn(), 'its two items are back in stock');
T::same('cancelled', $txnStatus('PAY-CAN'), 'the session is marked cancelled');
bkashRecordSession($pdo, 'BK1', 'PAY-LATE', 1210.00);
bkashAbandon($pdo, 'PAY-LATE', 'failed');
T::same(['paid', 'confirmed'], [$order('BK1')['payment_status'], $order('BK1')['status']], 'a paid order is never cancelled by a later failed attempt');
T::same(7, (int) $pdo->query('SELECT stock FROM products WHERE id = 1')->fetchColumn(), 'and no stock is returned for it');
