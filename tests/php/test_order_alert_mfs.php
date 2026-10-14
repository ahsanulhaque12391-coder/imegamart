<?php
/**
 * MFS payment evidence in the Telegram order alert.
 *
 * These payments are verified by hand in the wallet app, so the alert is only
 * useful if it carries the sender number and transaction id EXACTLY as stored —
 * the shop owner types them into bKash/Nagad to find the payment. A mangled or
 * missing value turns a two-second check into a support call.
 *
 * Synthetic orders only; everything is rolled back.
 */

require_once __DIR__ . '/../../public/api/utils/guard_schema.php';
require_once __DIR__ . '/../../public/api/utils/order_workflow.php';
require_once __DIR__ . '/../../public/api/utils/telegram_schema.php';
require_once __DIR__ . '/../../public/api/utils/checkout_leads.php';

$pdo = testDb();
if ($pdo === null) {
    T::group('order alert/MFS: SKIPPED (no test database available)');
    return;
}

testResetSchema($pdo);
// payment_status lives in the order-workflow schema, not the core installer.
orderWorkflowSchema($pdo);

$makeOrder = static function (string $id, string $payment, ?string $phone, ?string $txn, string $status = 'pending') use ($pdo): void {
    $pdo->prepare(
        "INSERT INTO orders (order_id, customer_name, customer_phone, district, address,
            subtotal, delivery, discount, total, payment, payment_phone, payment_txn_id, status)
         VALUES (?, 'রহিম উদ্দিন', '01712845630', 'ঢাকা', 'বাসা ১২', 1150, 70, 0, 1220, ?, ?, ?, ?)"
    )->execute([$id, $payment, $phone, $txn, $status]);
    $dbId = (int) $pdo->lastInsertId();
    $pdo->prepare(
        "INSERT INTO order_items (order_id, product_id, product_name, variant, quantity, price, total)
         VALUES (?, NULL, 'ডেস্ক ল্যাম্প', NULL, 1, 1150, 1150)"
    )->execute([$dbId]);
};

// ── Cash on delivery: nothing to verify, so nothing is added ────────────────
T::group('order alert/MFS: cash on delivery');
$makeOrder('MFSTEST-COD', 'cod', null, null);
$cod = orderConfirmedMessage($pdo, 'MFSTEST-COD', null);
T::ok(str_contains($cod, 'ক্যাশ অন ডেলিভারি'), 'the payment method is still named');
T::ok(!str_contains($cod, 'ট্রানজেকশন আইডি'), 'no transaction line on a COD order');
T::ok(!str_contains($cod, 'প্রেরকের নম্বর'), 'no sender line on a COD order');

// ── A wallet payment with complete evidence ────────────────────────────────
T::group('order alert/MFS: complete evidence');
$makeOrder('MFSTEST-BKASH', 'bkash', '01812345678', '9FD8A1BC72');
$bkash = orderConfirmedMessage($pdo, 'MFSTEST-BKASH', null);
T::ok(str_contains($bkash, 'প্রেরকের নম্বর: 01812345678'), 'the sender number is shown');
// Verbatim matters: the owner copies this into the wallet app.
T::ok(str_contains($bkash, 'ট্রানজেকশন আইডি: 9FD8A1BC72'), 'the transaction id is shown exactly as stored');
T::ok(!str_contains($bkash, '⚠️'), 'no warning when the evidence is complete');
T::ok(str_contains($bkash, 'মিলিয়ে নিন'), 'the owner is prompted to reconcile it');

// ── Evidence missing: say so loudly rather than look complete ───────────────
T::group('order alert/MFS: missing evidence');
$makeOrder('MFSTEST-NOTXN', 'nagad', '01812345678', null);
$noTxn = orderConfirmedMessage($pdo, 'MFSTEST-NOTXN', null);
T::ok(str_contains($noTxn, 'প্রেরকের নম্বর: 01812345678'), 'what is known is still shown');
T::ok(str_contains($noTxn, 'ট্রানজেকশন আইডি: ⚠️ দেওয়া হয়নি'), 'the absent transaction id is called out');
T::ok(str_contains($noTxn, 'অসম্পূর্ণ'), 'the alert warns before the order is dispatched');

// ── Legacy or hand-entered rubbish cannot reach the message ─────────────────
T::group('order alert/MFS: unusable values');
$makeOrder('MFSTEST-JUNK', 'upay', 'not-a-phone', 'bad id!!');
$junk = orderConfirmedMessage($pdo, 'MFSTEST-JUNK', null);
T::ok(!str_contains($junk, 'not-a-phone'), 'a malformed sender number is not printed');
T::ok(!str_contains($junk, 'bad id!!'), 'a malformed transaction id is not printed');
T::ok(str_contains($junk, 'অসম্পূর্ণ'), 'unusable evidence is reported as missing, not shown mangled');

// A transaction id is never passed through telegramNeutralize(), which swaps
// lookalikes in for "." and ":" — that would corrupt a value being copied.
T::group('order alert/MFS: no lookalike substitution');
$makeOrder('MFSTEST-DIGITS', 'rocket', '01912345678', '0123456789');
$digits = orderConfirmedMessage($pdo, 'MFSTEST-DIGITS', null);
T::ok(str_contains($digits, 'ট্রানজেকশন আইডি: 0123456789'), 'an all-digit id survives intact');

// ── A settled payment does not ask for reconciliation ──────────────────────
T::group('order alert/MFS: already paid');
$makeOrder('MFSTEST-PAID', 'bkash', '01812345678', 'PAID123456');
$pdo->prepare("UPDATE orders SET payment_status = 'paid' WHERE order_id = ?")->execute(['MFSTEST-PAID']);
$paid = orderConfirmedMessage($pdo, 'MFSTEST-PAID', null);
T::ok(str_contains($paid, 'ট্রানজেকশন আইডি: PAID123456'), 'the evidence is still recorded in the alert');
T::ok(!str_contains($paid, 'মিলিয়ে নিন'), 'no reconcile prompt once the payment is settled');

// ── Risk alert: only orders with a reason to doubt them are flagged ─────────
T::group('order alert/risk: history of cancelled orders');
$riskOrder = static function (string $id) use ($pdo): array {
    $stmt = $pdo->prepare('SELECT * FROM orders WHERE order_id = ?');
    $stmt->execute([$id]);
    return $stmt->fetch(PDO::FETCH_ASSOC);
};
T::ok(orderRiskReasons($pdo, $riskOrder('MFSTEST-COD')) === [], 'a customer with a clean history raises nothing');
$pdo->prepare("UPDATE orders SET status = 'cancelled' WHERE order_id = ?")->execute(['MFSTEST-JUNK']);
$reasons = orderRiskReasons($pdo, $riskOrder('MFSTEST-COD'));
T::ok(count($reasons) === 1 && str_contains($reasons[0], '1টি'), 'an earlier cancelled order on the same phone is a reason');
T::ok(orderRiskReasons($pdo, $riskOrder('MFSTEST-JUNK')) === [], 'an order never counts against itself');
$plain = orderPlacedMessage($pdo, $riskOrder('MFSTEST-COD'), []);
T::ok(str_contains($plain, 'নতুন অর্ডার') && !str_contains($plain, 'কারণ'), 'a clean order still alerts, without a warning');
$risk = orderPlacedMessage($pdo, $riskOrder('MFSTEST-COD'), $reasons);
T::ok(str_contains($risk, 'কনফার্মের আগে যাচাই করুন') && str_contains($risk, '• ' . $reasons[0]), 'the alert names the order as risky and says why');
T::ok(str_contains($risk, 'ডেস্ক ল্যাম্প'), 'the alert lists what was ordered');
