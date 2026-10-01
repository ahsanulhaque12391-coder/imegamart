<?php
/**
 * PayPulse dual-mode verification.
 *
 * These cover the rules that decide whether money moves: signature over the
 * raw bytes, replay protection, which orders a webhook may settle, and the
 * guarantee that switching the feature off never disables MFS checkout.
 *
 * No network, no real credentials, synthetic orders only.
 */

require_once __DIR__ . '/../../public/api/utils/guard_schema.php';
require_once __DIR__ . '/../../public/api/utils/paypulse.php';

$pdo = testDb();
if ($pdo === null) {
    T::group('paypulse: SKIPPED (no test database available)');
    return;
}
testResetSchema($pdo);
$pdo->exec('DROP TABLE IF EXISTS paypulse_events');
$pdo->exec('DROP TABLE IF EXISTS paypulse_sessions');
paypulseSchema($pdo);

$setSwitch = static function (bool $on, string $env = 'test') use ($pdo): void {
    $pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES ('paypulse_settings', ?)
                   ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)")
        ->execute([json_encode(['autoVerification' => $on, 'environment' => $env])]);
};

// ── Signature verification ─────────────────────────────────────────────────
// The webhook secret is read from the environment; without one configured,
// verification must refuse rather than accept.
T::group('paypulse: webhook signature');

// The harness blocks tests from loading real credentials, so the signing key is
// supplied explicitly here.
$secret = 'whsec_testsuite_key';
$body = '{"id":"evt_1","type":"payment.succeeded","data":{"orderRef":"X"}}';
$now = time();
$sign = static fn (string $b, int $t): string => hash_hmac('sha256', $t . '.' . $b, $secret);

T::same(true, paypulseVerifySignature($body, 't=' . $now . ',v1=' . $sign($body, $now), $now, $secret)['ok'],
    'a correctly signed body verifies');

// The signature covers the exact bytes: one changed character invalidates it.
T::same(false, paypulseVerifySignature($body . ' ', 't=' . $now . ',v1=' . $sign($body, $now), $now, $secret)['ok'],
    'a modified body no longer verifies');

T::same(false, paypulseVerifySignature($body, 't=' . $now . ',v1=' . hash_hmac('sha256', $now . '.' . $body, 'whsec_wrong'), $now, $secret)['ok'],
    'a signature made with another secret is refused');

// A captured delivery replayed later must not settle an order.
$old = $now - (PAYPULSE_TOLERANCE_SECONDS + 60);
T::same('stale_timestamp', paypulseVerifySignature($body, 't=' . $old . ',v1=' . $sign($body, $old), $now, $secret)['error'],
    'a delivery older than the tolerance window is refused');

// A future timestamp is equally a replay signal.
$future = $now + (PAYPULSE_TOLERANCE_SECONDS + 60);
T::same('stale_timestamp', paypulseVerifySignature($body, 't=' . $future . ',v1=' . $sign($body, $future), $now, $secret)['error'],
    'a delivery timestamped in the future is refused');

T::same('malformed_signature', paypulseVerifySignature($body, 'garbage', $now, $secret)['error'], 'a malformed header is refused');
T::same('malformed_signature', paypulseVerifySignature($body, 't=' . $now, $now, $secret)['error'], 'a header with no v1 is refused');
T::same('no_webhook_secret', paypulseVerifySignature($body, 't=' . $now . ',v1=x', $now, '')['error'], 'with no secret configured nothing verifies');

// ── Event replay protection ────────────────────────────────────────────────
T::group('paypulse: event replay');
T::same(true, paypulseClaimEvent($pdo, 'evt_replay_1', 'payment.succeeded', 'ps_1', 'ORD-1'), 'a new event is claimed');
T::same(false, paypulseClaimEvent($pdo, 'evt_replay_1', 'payment.succeeded', 'ps_1', 'ORD-1'), 'the same event is never claimed twice');
T::same(true, paypulseClaimEvent($pdo, 'evt_replay_2', 'payment.succeeded', 'ps_1', 'ORD-1'), 'a different event still claims');

// ── Which orders a webhook may settle ──────────────────────────────────────
T::group('paypulse: order-level authority');
T::same(PAYMENT_VERIFY_PAYPULSE, paypulseOrderMethod('paypulse'), 'a PayPulse order is verified by PayPulse');
T::same(PAYMENT_VERIFY_MANUAL, paypulseOrderMethod('manual'), 'a manual order is verified manually');
// Historical orders predate the column; they must read as manual, not crash
// and not be reclassified as automatic.
T::same(PAYMENT_VERIFY_MANUAL, paypulseOrderMethod(null), 'a legacy order with no stored method is treated as manual');
T::same(PAYMENT_VERIFY_MANUAL, paypulseOrderMethod(''), 'an empty stored method is treated as manual');
T::same(PAYMENT_VERIFY_MANUAL, paypulseOrderMethod('something_else'), 'an unrecognised value is treated as manual');

// ── The switch governs NEW orders only ─────────────────────────────────────
T::group('paypulse: switch governs new orders');

$setSwitch(false);
T::same(false, paypulseAvailableForNewOrders($pdo), 'switched off, automatic verification is unavailable');
T::same(PAYMENT_VERIFY_MANUAL, paypulseMethodForNewOrder($pdo, 'bkash', false), 'switched off, a bKash order is verified manually');
T::same(PAYMENT_VERIFY_MANUAL, paypulseMethodForNewOrder($pdo, 'nagad', false), 'switched off, a Nagad order is verified manually');

// Switching off must never remove MFS as a payment option — it only changes
// how the payment is verified. This is the whole point of the architecture.
T::same(PAYMENT_VERIFY_MANUAL, paypulseMethodForNewOrder($pdo, 'rocket', false), 'Rocket still checks out, verified manually');
T::same(PAYMENT_VERIFY_MANUAL, paypulseMethodForNewOrder($pdo, 'upay', false), 'upay still checks out, verified manually');

$setSwitch(true, 'test');
$keyMode = paypulseKeyMode();
if ($keyMode === 'test') {
    T::same(true, paypulseAvailableForNewOrders($pdo), 'switched on with a matching test key, automatic verification is available');
    T::same(PAYMENT_VERIFY_PAYPULSE, paypulseMethodForNewOrder($pdo, 'bkash', false), 'switched on, a bKash order is verified by PayPulse');
    // A live order must never be settleable by a test key.
    $setSwitch(true, 'live');
    T::same(false, paypulseAvailableForNewOrders($pdo), 'a test key cannot serve the live environment');
} else {
    // No usable key configured: the safe direction is manual, never a broken
    // automatic path that takes a customer's money with nothing to verify it.
    T::same(false, paypulseAvailableForNewOrders($pdo), 'switched on without a usable key, automatic verification stays unavailable');
    T::same(PAYMENT_VERIFY_MANUAL, paypulseMethodForNewOrder($pdo, 'bkash', false), 'missing credentials fall back to manual, not to a dead checkout');
}

// ── COD and the bKash gateway are untouched ────────────────────────────────
T::group('paypulse: other payment paths unaffected');
$setSwitch(true, 'test');
T::same(PAYMENT_VERIFY_MANUAL, paypulseMethodForNewOrder($pdo, 'cod', false), 'COD is never routed through PayPulse');
T::same(PAYMENT_VERIFY_MANUAL, paypulseMethodForNewOrder($pdo, 'bkash', true), 'an official bKash gateway order is not routed through PayPulse');

$pdo->exec("DELETE FROM site_settings WHERE setting_key = 'paypulse_settings'");
T::group('paypulse: unconfigured default');
T::same(false, paypulseSettings($pdo)['autoVerification'], 'with nothing saved, automatic verification is off');
T::same(PAYMENT_VERIFY_MANUAL, paypulseMethodForNewOrder($pdo, 'bkash', false), 'an unconfigured install uses manual verification');

// ── Settlement: which payments may mark an order paid ──────────────────────
// These are the rules PayPulse's own documentation sets out: underpayment is
// refused, overpayment settles, a test payment can never settle a live session,
// and the same payment can never finalize an order twice.
require_once __DIR__ . '/../../public/api/utils/order_workflow.php';
orderWorkflowSchema($pdo);
foreach ([
    "ALTER TABLE orders ADD COLUMN payment_verification_method VARCHAR(20) DEFAULT NULL",
] as $ddl) {
    try { $pdo->exec($ddl); } catch (PDOException $e) { /* already present */ }
}

/** Build one PayPulse order of $totalTaka with a session in $mode. */
$mkOrder = static function (string $ref, float $totalTaka, string $mode = 'test') use ($pdo): string {
    $pdo->prepare('DELETE FROM paypulse_sessions WHERE order_id = ?')->execute([$ref]);
    $pdo->prepare('DELETE FROM orders WHERE order_id = ?')->execute([$ref]);
    $pdo->prepare(
        "INSERT INTO orders (order_id, customer_name, customer_phone, district, address,
                             subtotal, delivery, discount, total, payment, payment_status,
                             payment_verification_method, status)
         VALUES (?, 'T', '01712345678', 'Dhaka', 'addr', ?, 0, 0, ?, 'bkash', 'pending', 'paypulse', 'pending')"
    )->execute([$ref, $totalTaka, $totalTaka]);
    $sid = 'ps_' . substr(md5($ref), 0, 24);
    $pdo->prepare(
        'INSERT INTO paypulse_sessions (order_id, session_id, status, mode, amount_minor, currency)
         VALUES (?, ?, "PENDING", ?, ?, "BDT")'
    )->execute([$ref, $sid, $mode, (int) round($totalTaka * 100)]);
    return $sid;
};
$pay = static function (string $sid, int $minor, string $mode = 'test', string $cur = 'BDT'): array {
    return ['sessionId' => $sid, 'mode' => $mode, 'currency' => $cur, 'amountMinor' => $minor,
            'transaction' => ['trxId' => '8H45KJ2L9M', 'provider' => 'bkash', 'sender' => '01712345678']];
};
$paidStatus = static function (string $ref) use ($pdo): string {
    $s = $pdo->prepare('SELECT payment_status FROM orders WHERE order_id = ?');
    $s->execute([$ref]);
    return (string) $s->fetchColumn();
};

T::group('paypulse/settle: the amount decides');

$sid = $mkOrder('PPS-EXACT', 1080.00);
$r = paypulseSettlePaid($pdo, 'PPS-EXACT', $pay($sid, 108000));
T::same(true, $r['settled'], 'the exact amount settles the order');
T::same('paid', $paidStatus('PPS-EXACT'), 'and the order is marked paid');

$sid = $mkOrder('PPS-SHORT', 1080.00);
$r = paypulseSettlePaid($pdo, 'PPS-SHORT', $pay($sid, 107999));
T::same(false, $r['settled'], 'one paisa short does not settle');
T::same('amount_mismatch', $r['result'], 'and is reported as an amount mismatch');
T::same('pending', $paidStatus('PPS-SHORT'), 'the order stays unpaid');

// PayPulse settles an overpayment, so refusing it would strand a customer who
// sent more than they owed: money gone, order unpaid.
$sid = $mkOrder('PPS-OVER', 1080.00);
$r = paypulseSettlePaid($pdo, 'PPS-OVER', $pay($sid, 120000));
T::same(true, $r['settled'], 'an overpayment settles the order');
T::same('paid', $paidStatus('PPS-OVER'), 'rather than leaving a paying customer unpaid');

T::group('paypulse/settle: a payment must belong to this order');

$sid = $mkOrder('PPS-MODE', 1080.00, 'test');
$r = paypulseSettlePaid($pdo, 'PPS-MODE', $pay($sid, 108000, 'live'));
T::same(false, $r['settled'], 'a live payment cannot settle a test session');
T::same('mode_mismatch', $r['result'], 'and says so');

$sid = $mkOrder('PPS-LIVE', 1080.00, 'live');
$r = paypulseSettlePaid($pdo, 'PPS-LIVE', $pay($sid, 108000, 'test'));
T::same(false, $r['settled'], 'a test payment can never settle a live session');
T::same('pending', $paidStatus('PPS-LIVE'), 'the live order stays unpaid');

$sid = $mkOrder('PPS-CUR', 1080.00);
$r = paypulseSettlePaid($pdo, 'PPS-CUR', $pay($sid, 108000, 'test', 'USD'));
T::same(false, $r['settled'], 'a non-BDT payment is refused');

$other = $mkOrder('PPS-OTHER', 500.00);
$mkOrder('PPS-TARGET', 1080.00);
$r = paypulseSettlePaid($pdo, 'PPS-TARGET', $pay($other, 108000));
T::same(false, $r['settled'], "another order's session cannot settle this one");
T::same('session_order_mismatch', $r['result'], 'and is named as a session/order mismatch');

T::group('paypulse/settle: an order is finalized exactly once');

$sid = $mkOrder('PPS-TWICE', 1080.00);
$first = paypulseSettlePaid($pdo, 'PPS-TWICE', $pay($sid, 108000));
$second = paypulseSettlePaid($pdo, 'PPS-TWICE', $pay($sid, 108000));
T::same(true, $first['settled'], 'the first delivery settles');
T::same(false, $second['settled'], 'the second does not settle again');
T::same('already_paid', $second['result'], 'it reports already_paid, so a retry is not an error');

$r = paypulseSettlePaid($pdo, 'PPS-NO-SUCH-ORDER', $pay('ps_nothing', 108000));
T::same(false, $r['settled'], 'an unknown order settles nothing');
T::same('unknown_order', $r['result'], 'and is named');

// A manual order must be immune to a PayPulse webhook, however well signed.
$pdo->prepare("UPDATE orders SET payment_verification_method = 'manual' WHERE order_id = ?")->execute(['PPS-SHORT']);
$r = paypulseSettlePaid($pdo, 'PPS-SHORT', $pay($sid, 108000));
T::same(false, $r['settled'], 'a manual order is never settled by PayPulse');
T::same('order_not_paypulse', $r['result'], 'the order, not the switch, decides');

foreach (['PPS-EXACT','PPS-SHORT','PPS-OVER','PPS-MODE','PPS-LIVE','PPS-CUR','PPS-OTHER','PPS-TARGET','PPS-TWICE'] as $ref) {
    $pdo->prepare('DELETE FROM paypulse_sessions WHERE order_id = ?')->execute([$ref]);
    $pdo->prepare('DELETE FROM orders WHERE order_id = ?')->execute([$ref]);
}
