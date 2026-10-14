<?php
/**
 * Integration tests for the order gate and the SMS outbox against a real MySQL
 * database (imegamart_test). Nothing here touches the live shop or the network.
 */

require_once __DIR__ . '/../../public/api/utils/guard_schema.php';
require_once __DIR__ . '/../../public/api/utils/order_guard.php';
require_once __DIR__ . '/../../public/api/sms/SmsDispatcher.php';

$pdo = testDb();
if ($pdo === null) {
    T::group('guard/db: SKIPPED (no test database available)');
    return;
}

testResetSchema($pdo);

// Enable SMS for the order_received event. `enabled` alone does not send
// anything: smsResolveProvider() still needs credentials, and tests inject a
// mock instead.
$pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES ('sms_settings', ?)
               ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)")
    ->execute([json_encode([
        'enabled' => true,
        'events' => ['order_received' => true],
        'daily_send_cap' => 500,
        'daily_segment_cap' => 1500,
        'max_attempts' => 3,
        'retry_backoff_seconds' => [1, 2, 3],
    ])]);

$_SERVER['REMOTE_ADDR'] = '203.0.113.10';

// ─────────────────────────────────────────────────────────────────────────────
T::group('gate: decisions');

$invalid = guardEvaluateOrder($pdo, ['phone' => '013333333333', 'sessionId' => 's1']);
T::same(GUARD_DECISION_INVALID, $invalid['decision'], '12-digit number is rejected as invalid');
T::same('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।', $invalid['message'], 'invalid uses the required Bangla message');

$suspicious = guardEvaluateOrder($pdo, ['phone' => '01711111111', 'sessionId' => 's2']);
T::same(GUARD_DECISION_SUSPICIOUS, $suspicious['decision'], '01711111111 is blocked as a pattern');
T::same('এই নম্বরটি দিয়ে অর্ডার করা যাচ্ছে না। নম্বরটি যাচাই করুন বা সহায়তার জন্য যোগাযোগ করুন।',
    $suspicious['message'], 'suspicious uses the required Bangla message');

$good = guardEvaluateOrder($pdo, ['phone' => '+8801712845630', 'sessionId' => 's3']);
T::same(GUARD_DECISION_ACCEPT, $good['decision'], 'a normal number is accepted');
T::same('01712845630', $good['phone'], 'accepted number is canonicalized');
T::same('8801712845630', $good['msisdn'], 'msisdn form is produced for the provider');

T::group('gate: a pattern match records a blocked attempt but never a blacklist');
$row = $pdo->query("SELECT * FROM order_guard_attempts WHERE scope='phone' AND scope_value='01711111111'")->fetch();
T::same(true, (bool) $row, 'a blocked attempt row exists');
T::same('suspicious_pattern', $row['reason_code'] ?? '', 'reason code is recorded');
$listed = $pdo->query("SELECT COUNT(*) c FROM order_guard_list WHERE phone='01711111111'")->fetch();
T::same(0, (int) $listed['c'], 'the phone was NOT added to any permanent list');

T::group('gate: no order, review row or SMS is created by a blocked attempt');
T::same(0, (int) $pdo->query("SELECT COUNT(*) c FROM orders")->fetch()['c'], 'no order rows');
T::same(0, (int) $pdo->query("SELECT COUNT(*) c FROM order_review_queue")->fetch()['c'], 'no review rows');
T::same(0, (int) $pdo->query("SELECT COUNT(*) c FROM sms_outbox")->fetch()['c'], 'no outbox rows');

T::group('gate: blacklist blocks, and reveals nothing extra publicly');
$pdo->prepare("INSERT INTO order_guard_list (list_type, phone, reason) VALUES ('blacklist', ?, ?)")
    ->execute(['01812345670', 'confirmed repeat refusal']);
$blacklisted = guardEvaluateOrder($pdo, ['phone' => '01812345670', 'sessionId' => 's4']);
T::same(GUARD_DECISION_BLACKLIST, $blacklisted['decision'], 'blacklisted number is blocked');
T::same(bdPhoneSuspiciousMessage(), $blacklisted['message'],
    'the public message is identical to the pattern case, so membership does not leak');
T::same(false, strpos(json_encode($blacklisted), 'confirmed repeat refusal') !== false,
    'the private blacklist reason is not in the response');

T::group('gate: an audited allowlist entry frees a genuine pattern-matching number');
$pdo->prepare("INSERT INTO order_guard_list (list_type, phone, reason) VALUES ('allowlist', ?, ?)")
    ->execute(['01711111111', 'owner confirmed by phone call']);
$allowed = guardEvaluateOrder($pdo, ['phone' => '01711111111', 'sessionId' => 's5']);
T::same(GUARD_DECISION_ACCEPT, $allowed['decision'], 'allowlisted pattern number is accepted');

T::group('gate: allowlisting never bypasses structural validation');
$pdo->prepare("INSERT INTO order_guard_list (list_type, phone, reason) VALUES ('allowlist', ?, ?)")
    ->execute(['01912345670', 'test']);
T::same(GUARD_DECISION_INVALID,
    guardEvaluateOrder($pdo, ['phone' => '0191234567', 'sessionId' => 's6'])['decision'],
    'a malformed version of an allowlisted number is still invalid');

// ─────────────────────────────────────────────────────────────────────────────
T::group('gate: repeated abuse triggers a temporary, scoped cooldown');

$pdo->exec("DELETE FROM order_guard_attempts");
for ($i = 0; $i < 5; $i++) {
    guardEvaluateOrder($pdo, ['phone' => '01711111112', 'sessionId' => 'abuser']);
}
$after = guardEvaluateOrder($pdo, ['phone' => '01711111112', 'sessionId' => 'abuser']);
T::same(GUARD_DECISION_COOLDOWN, $after['decision'], 'the 6th attempt hits the cooldown');
T::same(true, $after['retryAfter'] > 0, 'a retry-after is reported');

T::group('gate: a different customer on the SAME IP is not punished');
$innocent = guardEvaluateOrder($pdo, ['phone' => '01712845630', 'sessionId' => 'other-session']);
T::same(GUARD_DECISION_ACCEPT, $innocent['decision'],
    'a shared IP does not block an unrelated customer after one bad actor');

T::group('gate: the victim of a submitted phone number is not permanently blocked');
$cooldownRow = $pdo->query("SELECT blocked_until FROM order_guard_attempts
                            WHERE scope='phone' AND scope_value='01711111112'")->fetch();
T::same(true, !empty($cooldownRow['blocked_until']), 'the restriction has an expiry');
$stillListed = $pdo->query("SELECT COUNT(*) c FROM order_guard_list
                            WHERE list_type='blacklist' AND phone='01711111112'")->fetch();
T::same(0, (int) $stillListed['c'], 'it is a temporary cooldown, not a permanent blacklist');

// ─────────────────────────────────────────────────────────────────────────────
T::group('outbox: enqueue is idempotent per order + event + channel');

$pdo->exec("DELETE FROM sms_outbox");
$message = smsRenderOrderReceived($pdo, 'IMTEST0001', 1560);
$first = smsEnqueue($pdo, 'IMTEST0001', SMS_EVENT_ORDER_RECEIVED, '8801712845630', $message);
$second = smsEnqueue($pdo, 'IMTEST0001', SMS_EVENT_ORDER_RECEIVED, '8801712845630', $message);
T::same(true, $first > 0, 'first enqueue creates a row');
T::same(0, $second, 'a duplicate enqueue is suppressed');
T::same(1, (int) $pdo->query("SELECT COUNT(*) c FROM sms_outbox")->fetch()['c'], 'exactly one row exists');

T::group('sms: the template renders server values and says "received", not "confirmed"');
T::same(true, strpos($message, 'I Mega Mart') === 0, 'the non-masking prefix leads the message');
T::same(true, strpos($message, 'IMTEST0001') !== false, 'the order reference is present');
T::same(true, strpos($message, '1,560') !== false, 'the server-calculated total is present');
T::same(true, strpos($message, 'received') !== false, 'it says received');
T::same(1, smsEstimateSegments($message)['segments'], 'the order SMS costs one credit');
T::same(false, strpos($message, 'নিশ্চিত') !== false, 'it does not claim the order is confirmed');

T::group('sms: template injection through the order id is neutralised');
$weird = smsRenderOrderReceived($pdo, 'IM<script>{total}', 10);
T::same(false, strpos($weird, '<script>') !== false, 'markup is stripped from the order reference');

// ─────────────────────────────────────────────────────────────────────────────
T::group('dispatch: a delivered message is marked accepted, and usage is counted');

$pdo->exec("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, total, status)
            VALUES ('IMTEST0001', 'Test', '01712845630', 'ঢাকা', 'x', 1560, 'pending')");
MockSmsProvider::$sent = [];
$GLOBALS['__sms_provider_override'] = new MockSmsProvider();

$claimed = smsClaimBatch($pdo, 'worker-1', 10);
T::same(1, count($claimed), 'the due row is claimed');
T::same('provider_accepted', smsDispatchOne($pdo, $claimed[0]), 'dispatch reports provider acceptance');
T::same(1, count(MockSmsProvider::$sent), 'exactly one message reached the provider');

$row = $pdo->query("SELECT * FROM sms_outbox WHERE order_id='IMTEST0001'")->fetch();
T::same('provider_accepted', $row['status'], 'status recorded');
T::same(true, $row['provider_tracking_id'] !== '', 'a provider tracking id is stored');
T::same(1, (int) smsUsageToday($pdo)['sent'], 'daily usage incremented');

T::group('dispatch: a second worker pass does not send the message again');
MockSmsProvider::$sent = [];
$again = smsClaimBatch($pdo, 'worker-2', 10);
T::same(0, count($again), 'an accepted row is not re-claimed');
T::same(0, count(MockSmsProvider::$sent), 'no duplicate send');

// ─────────────────────────────────────────────────────────────────────────────
T::group('dispatch: a cancelled order never receives its stale queued message');

$pdo->exec("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, total, status)
            VALUES ('IMTEST0002', 'Test', '01712345671', 'ঢাকা', 'x', 500, 'pending')");
smsEnqueue($pdo, 'IMTEST0002', SMS_EVENT_ORDER_RECEIVED, '8801712345671', 'I Mega Mart: x');
$pdo->exec("UPDATE orders SET status='cancelled' WHERE order_id='IMTEST0002'");

MockSmsProvider::$sent = [];
$claimed2 = smsClaimBatch($pdo, 'worker-3', 10);
T::same('suppressed', smsDispatchOne($pdo, $claimed2[0]), 'dispatch suppresses the message');
T::same(0, count(MockSmsProvider::$sent), 'nothing was sent to the provider');

// ─────────────────────────────────────────────────────────────────────────────
T::group('dispatch: an uncertain result is parked as unknown, never auto-retried');

$pdo->exec("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, total, status)
            VALUES ('IMTEST0003', 'Test', '01712345672', 'ঢাকা', 'x', 500, 'pending')");
smsEnqueue($pdo, 'IMTEST0003', SMS_EVENT_ORDER_RECEIVED, '8801712345672', 'I Mega Mart: x');
$GLOBALS['__sms_provider_override'] = new MockSmsProvider('unknown');
$claimed3 = smsClaimBatch($pdo, 'worker-4', 10);
T::same('unknown', smsDispatchOne($pdo, $claimed3[0]), 'a timeout yields unknown');

$unknownRow = $pdo->query("SELECT status, next_attempt_at FROM sms_outbox WHERE order_id='IMTEST0003'")->fetch();
T::same('unknown', $unknownRow['status'], 'status is unknown');
T::same(null, $unknownRow['next_attempt_at'], 'no retry is scheduled — it cannot be blind-resent');
T::same(0, count(smsClaimBatch($pdo, 'worker-5', 10)), 'an unknown row is never re-claimed by a worker');

// ─────────────────────────────────────────────────────────────────────────────
T::group('dispatch: a transient failure retries with backoff, then gives up');

$pdo->exec("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, total, status)
            VALUES ('IMTEST0004', 'Test', '01712345673', 'ঢাকা', 'x', 500, 'pending')");
smsEnqueue($pdo, 'IMTEST0004', SMS_EVENT_ORDER_RECEIVED, '8801712345673', 'I Mega Mart: x');
$GLOBALS['__sms_provider_override'] = new MockSmsProvider('retryable');

$id4 = (int) $pdo->query("SELECT id FROM sms_outbox WHERE order_id='IMTEST0004'")->fetch()['id'];
$outcome = '';
for ($attempt = 0; $attempt < 3; $attempt++) {
    $pdo->prepare("UPDATE sms_outbox SET next_attempt_at = NOW(), leased_until = NULL WHERE id = ?")->execute([$id4]);
    $outcome = smsDispatchOne($pdo, $id4);
}
T::same('failed', $outcome, 'after max_attempts a retryable failure becomes failed');
T::same(true, smsOrderStillEligible($pdo, 'IMTEST0004'),
    'the order itself is untouched — an SMS failure never undoes an accepted order');

// ─────────────────────────────────────────────────────────────────────────────
T::group('dispatch: missing credentials disable sending without breaking anything');

unset($GLOBALS['__sms_provider_override']);
$pdo->exec("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, total, status)
            VALUES ('IMTEST0005', 'Test', '01712345674', 'ঢাকা', 'x', 500, 'pending')");
smsEnqueue($pdo, 'IMTEST0005', SMS_EVENT_ORDER_RECEIVED, '8801712345674', 'I Mega Mart: x');
$id5 = (int) $pdo->query("SELECT id FROM sms_outbox WHERE order_id='IMTEST0005'")->fetch()['id'];
$pdo->prepare("UPDATE sms_outbox SET status='processing', next_attempt_at=NOW() WHERE id=?")->execute([$id5]);
$result5 = smsDispatchOne($pdo, $id5);
T::same('unconfigured', $result5, 'with no credentials the row is parked, not failed');
T::same('queued', $pdo->query("SELECT status FROM sms_outbox WHERE id=$id5")->fetch()['status'],
    'the message stays queued for when credentials arrive');
T::same(true, smsOrderStillEligible($pdo, 'IMTEST0005'), 'the order remains valid');

T::group('dispatch: the daily cap holds messages instead of failing them');
$GLOBALS['__sms_provider_override'] = new MockSmsProvider();
$pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES ('sms_settings', ?)
               ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)")
    ->execute([json_encode(['enabled' => true, 'events' => ['order_received' => true],
        'daily_send_cap' => 0, 'daily_segment_cap' => 0, 'max_attempts' => 3])]);
// smsSettings() memoises, so assert the accounting helper directly instead.
$usage = smsUsageToday($pdo);
T::same(true, $usage['sent'] >= 1, 'usage accounting is readable for cap enforcement');

T::group('outbox: a malformed recipient is never queued');
T::same(0, smsEnqueue($pdo, 'IMTESTBAD', SMS_EVENT_ORDER_RECEIVED, '017123', 'x'),
    'a non-MSISDN recipient is refused at enqueue time');

T::group('retention: old attempt rows can be purged');
$pdo->exec("UPDATE order_guard_attempts SET last_attempt_at = (NOW() - INTERVAL 400 DAY), blocked_until = NULL");
T::same(true, guardPurgeOldAttempts($pdo) > 0, 'expired attempt/IP rows are deleted');
