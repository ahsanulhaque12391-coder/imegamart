<?php
/**
 * A Purchase that Meta, TikTok or GA4 did not accept is tried again by the
 * cron worker: spaced out, a fixed number of times, only for the platform that
 * failed, and never for an order that stopped being a sale. Senders are fakes;
 * nothing goes over the network.
 */
require_once __DIR__ . '/../../public/api/utils/guard_schema.php';
require_once __DIR__ . '/../../public/api/utils/order_workflow.php';
require_once __DIR__ . '/../../public/api/utils/server_tracking.php';

$pdo = testDb();
if ($pdo === null) {
    T::group('purchase/retry: SKIPPED (no test database available)');
    return;
}
testResetSchema($pdo);
orderWorkflowSchema($pdo);
foreach (['purchase_events', 'purchase_event_dispatch', 'purchase_context'] as $prTable) {
    $pdo->exec("DROP TABLE IF EXISTS $prTable");
}
$prSeq = 0;
$prOrder = static function (string $status = 'confirmed', string $name = 'রহিম') use ($pdo, &$prSeq): string {
    $orderId = (string) (27000 + ++$prSeq);
    $pdo->prepare("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, subtotal, delivery, discount, total, payment, status)
                   VALUES (?, ?, '01712845630', 'ঢাকা', 'x', 1000, 60, 0, 1060, 'cod', ?)")->execute([$orderId, $name, $status]);
    return $orderId;
};
$prSent = []; // every try: [platform, event_id, event_time]
$prUp = ['meta' => true, 'tiktok' => true, 'ga4' => true];
$prSenders = [];
foreach (PURCHASE_PLATFORMS as $prPlatform) {
    $prSenders[$prPlatform] = static function (array $payload) use (&$prSent, &$prUp, $prPlatform): bool {
        $prSent[] = [$prPlatform, $payload['event_id'], $payload['event_time']];
        return $prUp[$prPlatform];
    };
}
$prPass = static function (string $orderId, int $minutes) use ($pdo): void {
    $pdo->prepare("UPDATE purchase_event_dispatch SET updated_at = NOW() - INTERVAL $minutes MINUTE WHERE order_id = ?")->execute([$orderId]);
};
$prStatus = static fn (string $orderId): array => array_map(static fn (array $s): string => $s['status'] . ' ' . $s['attempts'], purchaseDispatchStatuses($pdo, $orderId));

T::group('purchase/retry: only the platform that failed is tried again');
$prUp['meta'] = false;
$prA = $prOrder();
$prFirst = purchaseDispatchOrder($pdo, $prA, false, '', $prSenders);
T::same(['meta' => 'failed_retryable', 'tiktok' => 'sent', 'ga4' => 'sent'], $prFirst['platforms'], 'Meta is down while the order is confirmed');
T::same(['meta' => 'retry 1', 'tiktok' => 'sent 1', 'ga4' => 'sent 1'], $prStatus($prA), 'one try each');
T::same(0, purchaseRetryRun($pdo, $prSenders)['purchase_retried'], 'a minute later it is not due yet');
$prUp['meta'] = true;
$prPass($prA, 6);
$prSent = [];
T::same(['purchase_retried' => 1, 'purchase_sent' => 1], purchaseRetryRun($pdo, $prSenders), 'after five minutes the worker sends it');
T::same([['meta', $prFirst['event_id']]], array_map(static fn (array $s): array => array_slice($s, 0, 2), $prSent), 'to Meta only, with the same event id');
$prPass($prA, 5000);
T::same(0, purchaseRetryRun($pdo, $prSenders)['purchase_retried'], 'and never again');

T::group('purchase/retry: spaced out, then it gives up');
$prUp['meta'] = false;
$prB = $prOrder();
purchaseDispatchOrder($pdo, $prB, false, '', $prSenders);
$prTimes = [];
foreach (PURCHASE_RETRY_AFTER as $prMinutes) {
    $prPass($prB, $prMinutes - 1);
    $prEarly = purchaseRetryRun($pdo, $prSenders)['purchase_retried'];
    $prPass($prB, $prMinutes + 1);
    $prTimes[] = [$prEarly, purchaseRetryRun($pdo, $prSenders)['purchase_retried']];
}
T::same(array_fill(0, 5, [0, 1]), $prTimes, 'each try waits its turn: 5 min, 30 min, 2 h, 8 h, 20 h');
T::same('failed 6', $prStatus($prB)['meta'], 'after six tries it stays failed, for the admin to see');
$prPass($prB, 100000);
T::same(0, purchaseRetryRun($pdo, $prSenders)['purchase_retried'], 'the worker leaves it alone');
T::ok(array_sum(PURCHASE_RETRY_AFTER) < 48 * 60, 'all tries fall inside the 48 hours in which a repeated event id is recognised');

T::group('purchase/retry: the admin sends it again');
$prUp['meta'] = true;
$prSent = [];
T::same(['meta' => 'sent', 'tiktok' => 'already_sent', 'ga4' => 'already_sent'], purchaseResend($pdo, $prB, 'admin@example.test', $prSenders)['platforms'], 'a failed one goes out, an accepted one does not go twice');
T::same(1, count($prSent), 'one request in all');

T::group('purchase/retry: failures from weeks ago');
$prUp['meta'] = false;
$prG = $prOrder();
purchaseDispatchOrder($pdo, $prG, false, '', $prSenders);
$pdo->exec("UPDATE purchase_event_dispatch SET first_sent_at = NOW() - INTERVAL 20 DAY WHERE order_id = '$prG'");
$prPass($prG, 28800);
T::same(0, purchaseRetryRun($pdo, $prSenders)['purchase_retried'], 'are not reported by the worker as if they were new sales');
T::same('failed 1', $prStatus($prG)['meta'], 'the admin sees them as failed');
purchaseResend($pdo, $prG, 'admin@example.test', $prSenders);
$prPass($prG, 6);
$prUp['meta'] = true;
T::same(1, purchaseRetryRun($pdo, $prSenders)['purchase_sent'], 'once an admin sends one again, the worker helps with that one too');

T::group('purchase/retry: an order that is no longer a sale');
$prUp['tiktok'] = false;
$prC = $prOrder();
purchaseDispatchOrder($pdo, $prC, false, '', $prSenders);
$pdo->exec("UPDATE orders SET status = 'cancelled' WHERE order_id = '$prC'");
$prPass($prC, 10);
$prSent = [];
purchaseRetryRun($pdo, $prSenders);
T::same([[], 'stopped 1'], [$prSent, $prStatus($prC)['tiktok']], 'nothing is sent for a cancelled order, and it is not looked at every minute');
T::same('', purchaseResend($pdo, $prC, 'admin@example.test', $prSenders)['event_id'], 'nor can an admin send it by mistake');

T::group('purchase/retry: a request that died half way');
$prUp['tiktok'] = true;
$prD = $prOrder();
purchaseEventFor($pdo, $pdo->query("SELECT * FROM orders WHERE order_id = '$prD'")->fetch(), []);
purchaseClaimDispatch($pdo, $prD, 'meta');
$prPass($prD, 10);
T::same(0, purchaseRetryRun($pdo, $prSenders)['purchase_retried'], 'is left alone while it may still be running');
$prPass($prD, 16);
T::same(1, purchaseRetryRun($pdo, $prSenders)['purchase_sent'], 'and finished after a quarter of an hour');

T::group('purchase/retry: what a late try reports');
$prE = $prOrder();
$prUp['ga4'] = false;
purchaseDispatchOrder($pdo, $prE, false, '', $prSenders);
$pdo->exec("UPDATE purchase_events SET occurred_at = NOW() - INTERVAL 20 HOUR WHERE order_id = '$prE'");
$prPass($prE, 6);
$prSent = [];
purchaseRetryRun($pdo, $prSenders);
T::ok(abs($prSent[0][2] - (time() - 20 * 3600)) < 60, 'the time of the sale, not of the retry');
$pdo->exec("UPDATE purchase_events SET occurred_at = NOW() - INTERVAL 20 DAY WHERE order_id = '$prE'");
$prSent = [];
purchaseResend($pdo, $prE, 'admin@example.test', $prSenders);
T::ok($prSent[0][2] > time() - 7 * 86400, 'but never older than the seven days Meta accepts');
$_COOKIE['_imm_uid'] = 'admin-browser-0001';
T::same(false, isset(buildTrackingPayload('Purchase', 'e', ['customer_phone' => '01712845630'])['user_data']['external_id']), "and never the admin's own visitor id");
unset($_COOKIE['_imm_uid']);

T::group('purchase/retry: test orders');
$prF = $prOrder('confirmed', 'Test Order');
$prUp['ga4'] = true;
$prUp['meta'] = false;
purchaseDispatchOrder($pdo, $prF, true, 'admin@example.test', $prSenders);
$prPass($prF, 6);
$prUp['meta'] = true;
T::same(1, purchaseRetryRun($pdo, $prSenders)['purchase_sent'], 'a test Purchase the admin asked for is finished too');
