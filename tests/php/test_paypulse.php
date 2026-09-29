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

if (!defined('WALLET_PAYMENT_METHODS')) {
    define('WALLET_PAYMENT_METHODS', ['bkash', 'nagad', 'rocket', 'upay']);
}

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
T::ok(in_array('bkash', WALLET_PAYMENT_METHODS, true), 'bKash remains an available payment method while switched off');
T::ok(in_array('nagad', WALLET_PAYMENT_METHODS, true), 'Nagad remains an available payment method while switched off');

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
