<?php
/** Email outbox integration: enqueue, channel isolation, dispatch, suppression. */

require_once __DIR__ . '/../../public/api/utils/guard_schema.php';
require_once __DIR__ . '/../../public/api/sms/SmsDispatcher.php';

$pdo = testDb();
if ($pdo === null) {
    T::group('mail/db: SKIPPED (no test database available)');
    return;
}

testResetSchema($pdo);

$pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES ('mail_settings', ?)
               ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)")
    ->execute([json_encode([
        'enabled' => true,
        'events' => ['order_received' => true, 'customer_password_reset' => true],
        'max_attempts' => 3,
        'retry_backoff_seconds' => [1, 2, 3],
    ])]);

$order = [
    'order_id' => 'IMMAIL0001', 'customer_name' => 'টেস্ট', 'subtotal' => 1150.00,
    'delivery' => 70.00, 'discount' => 0.00, 'total' => 1220.00, 'payment' => 'cod',
    'items' => [['name' => 'ল্যাম্প', 'variant' => '', 'qty' => 1, 'price' => 1150.00, 'line_total' => 1150.00]],
];
$rendered = mailOrderTemplate($order, 'order_received');

T::group('mail/db: enqueue is idempotent per reference + event + channel');
$first = mailEnqueue($pdo, 'IMMAIL0001', 'order_received', 'buyer@example.com', $rendered);
$second = mailEnqueue($pdo, 'IMMAIL0001', 'order_received', 'buyer@example.com', $rendered);
T::same(true, $first > 0, 'the first enqueue creates a row');
T::same(0, $second, 'a duplicate enqueue is suppressed');

T::group('mail/db: email and SMS occupy separate channels for the same order');
$sms = smsEnqueue($pdo, 'IMMAIL0001', SMS_EVENT_ORDER_RECEIVED, '8801712845630', 'I Mega Mart: x');
T::same(true, $sms > 0, 'the SMS row coexists with the email row');
$rows = $pdo->query("SELECT channel FROM sms_outbox WHERE order_id='IMMAIL0001' ORDER BY channel")->fetchAll();
T::same(2, count($rows), 'exactly two rows for this order');
T::same('email', $rows[0]['channel'], 'one is the email channel');
T::same('sms', $rows[1]['channel'], 'the other is the sms channel');

T::group('mail/db: a malformed address is never queued');
T::same(0, mailEnqueue($pdo, 'IMMAILBAD', 'order_received', 'not-an-email', $rendered),
    'an invalid recipient is refused at enqueue time');
T::same(0, mailEnqueue($pdo, 'IMMAILBAD2', 'order_received', "a@b.com\r\nBcc: x@y.com", $rendered),
    'a header-injection attempt is refused at enqueue time');

T::group('mail/db: a disabled event is not queued');
T::same(0, mailEnqueue($pdo, 'IMMAIL0001', 'order_confirmed', 'buyer@example.com', $rendered),
    'an event switched off in settings queues nothing');

T::group('mail/db: account mail uses its own reference namespace and priority');
$resetRendered = mailPasswordResetTemplate('টেস্ট', 'https://example.com/r?t=1', 15, false);
$resetId = mailEnqueue($pdo, 'acct:42', 'customer_password_reset', 'user@example.com', $resetRendered, MAIL_PRIORITY_SECURITY);
T::same(true, $resetId > 0, 'a reset email is queued');
$resetRow = $pdo->query("SELECT priority, mail_profile FROM sms_outbox WHERE order_id='acct:42'")->fetch();
T::same(1, (int) $resetRow['priority'], 'security mail carries the highest priority');
T::same('customer', $resetRow['mail_profile'], 'it is routed to the customer profile');

T::group('mail/db: the worker claims the highest-priority row first');
$claimed = smsClaimBatch($pdo, 'worker-mail', 1);
T::same(1, count($claimed), 'one row claimed');
$claimedRow = $pdo->query("SELECT order_id FROM sms_outbox WHERE id=" . (int) $claimed[0])->fetch();
T::same('acct:42', $claimedRow['order_id'], 'the reset email outranks the routine order mail');

T::group('mail/db: unconfigured SMTP parks the message, it never fails the order');
$outcome = mailDispatchOne($pdo, (int) $claimed[0]);
T::same('unconfigured', $outcome, 'dispatch reports the profile as unconfigured');
$parked = $pdo->query("SELECT status, last_error FROM sms_outbox WHERE id=" . (int) $claimed[0])->fetch();
T::same('queued', $parked['status'], 'the message stays queued for when SMTP arrives');
T::same(true, strpos((string) $parked['last_error'], 'not configured') !== false, 'the reason is recorded');

T::group('mail/db: a cancelled order suppresses its queued email');
$pdo->exec("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, total, status)
            VALUES ('IMMAIL0001', 'T', '01712845630', 'ঢাকা', 'x', 1220, 'cancelled')");
$emailId = (int) $pdo->query("SELECT id FROM sms_outbox WHERE order_id='IMMAIL0001' AND channel='email'")->fetch()['id'];
T::same('suppressed', mailDispatchOne($pdo, $emailId), 'the email is suppressed at dispatch time');

T::group('mail/db: account mail is NOT suppressed by unrelated order state');
T::same(true, mailStillEligible($pdo, 'acct:42', 'customer_password_reset'),
    'a password reset stays eligible regardless of any order');

T::group('mail/db: the channel router sends each row to the right dispatcher');
$smsId = (int) $pdo->query("SELECT id FROM sms_outbox WHERE order_id='IMMAIL0001' AND channel='sms'")->fetch()['id'];
$pdo->prepare("UPDATE sms_outbox SET status='processing', leased_until=NULL WHERE id=?")->execute([$smsId]);
T::same('suppressed', outboxDispatchOne($pdo, $smsId), 'the sms row goes to the sms dispatcher (cancelled order)');
