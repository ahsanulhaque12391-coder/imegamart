<?php
/**
 * §13 purchase eligibility and event identity.
 *
 * The defect being fixed, captured before the change: for order IMD3A132F32156
 * the backend emitted CAPI event_id 1b2bc25c-113f-4ce9-a02d-d1dd28a01408 while
 * the browser generated its own UUID, because trackPurchase() had no parameter
 * to receive a server id. Meta and TikTok match on event_id, so the purchase
 * was reported twice.
 */

require_once __DIR__ . '/../../public/api/utils/purchase_events.php';

$pdo = testDb();
if ($pdo === null) {
    T::group('purchase/db: SKIPPED (no test database available)');
    return;
}
$pdo->exec("DROP TABLE IF EXISTS purchase_events");
$pdo->exec("DROP TABLE IF EXISTS purchase_event_dispatch");
purchaseEventsSchema($pdo);

T::group('purchase: COD is a purchase on acceptance; payment stays pending');
$cod = purchaseEligibility(['status' => 'pending', 'payment' => 'cod']);
T::same(true, $cod['eligible'], 'an accepted COD order is a purchase');
T::same('cod_accepted', $cod['reason'], 'the reason records the COD rule');

T::group('purchase: an online payment is NOT a purchase until verified');
$unverified = purchaseEligibility(['status' => 'pending', 'payment' => 'bkash']);
T::same(false, $unverified['eligible'], 'an unverified bKash order is not a purchase');
T::same('online_payment_unverified', $unverified['reason'], 'the reason names the missing verification');

// A transaction id the customer typed is a claim, not a verification.
$claimed = purchaseEligibility(['status' => 'pending', 'payment' => 'bkash', 'payment_txn_id' => 'ABC123']);
T::same(false, $claimed['eligible'], 'a customer-supplied TxnID alone does not make it a purchase');

$verified = purchaseEligibility(['status' => 'pending', 'payment' => 'bkash', 'payment_verified' => true]);
T::same(true, $verified['eligible'], 'a gateway-verified payment is a purchase');

$paidStatus = purchaseEligibility(['status' => 'confirmed', 'payment' => 'bkash', 'payment_status' => 'paid']);
T::same(true, $paidStatus['eligible'], 'a paid payment_status also qualifies');

T::group('purchase: blocked, review, cancelled and test orders are never purchases');
foreach (['cancelled', 'rejected', 'blocked', 'failed', 'refunded', 'needs_review', 'test'] as $status) {
    $verdict = purchaseEligibility(['status' => $status, 'payment' => 'cod']);
    T::same(false, $verdict['eligible'], "status '$status' is not a purchase");
    T::same('status_' . $status, $verdict['reason'], "the reason names status '$status'");
}
T::same(false, purchaseEligibility(['payment' => 'cod'])['eligible'], 'an order with no status is not a purchase');

T::group('purchase: one order mints exactly one identity');
$order = ['order_id' => 'IMPUR0001', 'status' => 'pending', 'payment' => 'cod'];
$amounts = ['items_value' => 2300.00, 'shipping' => 70.00, 'discount' => 100.00, 'order_total' => 2270.00];

$first = purchaseEventFor($pdo, $order, $amounts);
T::same(true, $first !== null, 'an eligible order mints an event');
T::same(36, strlen((string) $first['event_id']), 'the event id is a UUID');
T::same(true, (bool) preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/', (string) $first['event_id']),
    'it is a well-formed RFC 4122 v4 UUID');

// This is the property that makes a retry a retry rather than a second purchase.
$second = purchaseEventFor($pdo, $order, $amounts);
T::same($first['event_id'], $second['event_id'], 'asking again returns the SAME event id');
T::same($first['occurred_at'], $second['occurred_at'], 'and the SAME occurrence time');
T::same(1, (int) $pdo->query("SELECT COUNT(*) c FROM purchase_events WHERE order_id='IMPUR0001'")->fetch()['c'],
    'exactly one purchase_events row exists');

T::group('purchase: amounts are stored per platform semantics, discount applied once');
T::same('2300.00', (string) $first['items_value'], 'items_value is the item subtotal (GA4 purchase value)');
T::same('70.00', (string) $first['shipping'], 'shipping is separate, not folded into the value');
T::same('100.00', (string) $first['discount'], 'the discount is recorded once');
T::same('2270.00', (string) $first['order_total'], 'the order total is kept distinct from the GA4 value');
T::same('BDT', (string) $first['currency'], 'the currency is BDT');
// items_value - discount + shipping must reconcile to the order total.
$reconciled = (float) $first['items_value'] - (float) $first['discount'] + (float) $first['shipping'];
T::same(2270.00, round($reconciled, 2), 'items - discount + shipping reconciles to the total');

T::group('purchase: an ineligible order mints nothing at all');
foreach ([
    ['order_id' => 'IMPUR_CANCELLED', 'status' => 'cancelled', 'payment' => 'cod'],
    ['order_id' => 'IMPUR_REVIEW', 'status' => 'needs_review', 'payment' => 'cod'],
    ['order_id' => 'IMPUR_UNPAID', 'status' => 'pending', 'payment' => 'bkash'],
] as $bad) {
    T::same(null, purchaseEventFor($pdo, $bad, $amounts), "no event for {$bad['order_id']}");
    T::same(0, (int) $pdo->prepare("SELECT COUNT(*) c FROM purchase_events WHERE order_id = ?")
        ->execute([$bad['order_id']]) === false ? 0 : (int) (function () use ($pdo, $bad) {
            $q = $pdo->prepare("SELECT COUNT(*) c FROM purchase_events WHERE order_id = ?");
            $q->execute([$bad['order_id']]);
            return $q->fetch()['c'];
        })(), "no row stored for {$bad['order_id']}");
}

T::group('purchase: emission is claimed once per order + platform + source');
T::same(true, purchaseClaimDispatch($pdo, 'IMPUR0001', 'meta', 'server'), 'the first server claim wins');
// A refresh, a back-navigation, a repeated callback and a retry all land here.
T::same(false, purchaseClaimDispatch($pdo, 'IMPUR0001', 'meta', 'server'), 'a second server claim is refused');
T::same(false, purchaseClaimDispatch($pdo, 'IMPUR0001', 'meta', 'server'), 'and a third');

T::group('purchase: platforms and sources are independent');
T::same(true, purchaseClaimDispatch($pdo, 'IMPUR0001', 'tiktok', 'server'), 'tiktok is claimed separately');
T::same(true, purchaseClaimDispatch($pdo, 'IMPUR0001', 'meta', 'browser'), 'the browser copy is its own claim');
T::same(3, (int) $pdo->query("SELECT COUNT(*) c FROM purchase_event_dispatch WHERE order_id='IMPUR0001'")->fetch()['c'],
    'three independent dispatch rows');

T::group('purchase: an outcome is recorded without claiming delivery');
purchaseRecordDispatch($pdo, 'IMPUR0001', 'meta', 'sent', 'accepted', '', 'server');
$row = $pdo->query("SELECT status, response_category FROM purchase_event_dispatch
                     WHERE order_id='IMPUR0001' AND platform='meta' AND source='server'")->fetch();
T::same('sent', $row['status'], 'the status records the send');
T::same('accepted', $row['response_category'], 'the category records HTTP acceptance');
// "accepted" deliberately never becomes "attributed" or "reported".
T::same(false, in_array($row['response_category'], ['attributed', 'reported', 'delivered'], true),
    'HTTP acceptance is never recorded as attribution');

T::group('purchase: a failure is retryable within a bounded budget');
purchaseRecordDispatch($pdo, 'IMPUR0001', 'tiktok', 'failed', 'http_500', 'upstream error', 'server');
purchaseReleaseDispatch($pdo, 'IMPUR0001', 'tiktok', 'server');
$retry = $pdo->query("SELECT status, attempts FROM purchase_event_dispatch
                       WHERE order_id='IMPUR0001' AND platform='tiktok'")->fetch();
T::same('retry', $retry['status'], 'a transient failure is released for retry');
T::same(1, (int) $retry['attempts'], 'one try counts as one attempt; the next claim counts the next');

T::group('purchase: a review approval can make an order eligible exactly once');
$held = ['order_id' => 'IMPUR_HELD', 'status' => 'needs_review', 'payment' => 'cod'];
T::same(null, purchaseEventFor($pdo, $held, $amounts), 'while held, nothing is emitted');
$approved = ['order_id' => 'IMPUR_HELD', 'status' => 'pending', 'payment' => 'cod'];
$afterApproval = purchaseEventFor($pdo, $approved, $amounts);
T::same(true, $afterApproval !== null, 'approval makes it eligible');
// Later confirmation/dispatch/delivery must not emit again.
foreach (['confirmed', 'processing', 'dispatched', 'delivered'] as $later) {
    $again = purchaseEventFor($pdo, ['order_id' => 'IMPUR_HELD', 'status' => $later, 'payment' => 'cod'], $amounts);
    T::same($afterApproval['event_id'], $again['event_id'], "status '$later' reuses the original id, never a new one");
}
T::same(1, (int) $pdo->query("SELECT COUNT(*) c FROM purchase_events WHERE order_id='IMPUR_HELD'")->fetch()['c'],
    'still exactly one purchase for that order');

T::group('purchase: event ids are unique across orders');
$ids = [];
for ($i = 0; $i < 20; $i++) {
    $e = purchaseEventFor($pdo, ['order_id' => "IMUNIQ$i", 'status' => 'pending', 'payment' => 'cod'], $amounts);
    $ids[] = $e['event_id'];
}
T::same(20, count(array_unique($ids)), 'twenty orders produce twenty distinct event ids');

T::group('purchase: the shop\'s own test orders are never a purchase');
$test = purchaseEligibility(['status' => 'confirmed', 'payment' => 'cod', 'customer_name' => 'Test Order Ahsanul']);
T::same(false, $test['eligible'], 'a "Test Order" name is not a purchase');
T::same('test_order', $test['reason'], 'the reason names the test order');
T::same(false, purchaseEligibility(['status' => 'confirmed', 'payment' => 'cod', 'customer_name' => 'Rahim', 'notes' => 'TEST ORDER - do not ship'])['eligible'], 'the mark in the notes counts too');
T::same(true, purchaseEligibility(['status' => 'confirmed', 'payment' => 'cod', 'customer_name' => 'Testa Rahman'])['eligible'], 'a name that merely starts with "Test" is a real customer');
T::same(null, purchaseEventFor($pdo, ['order_id' => 'IMTESTORD', 'status' => 'confirmed', 'payment' => 'cod', 'customer_name' => 'Test order'], $amounts), 'no event id is minted for a test order');

T::group('purchase: admin test override mints once, and only for test orders');
$override = purchaseEventFor($pdo, ['order_id' => 'IMTESTORD', 'status' => 'confirmed', 'payment' => 'cod', 'customer_name' => 'Test order'], $amounts, true);
T::ok($override !== null, 'the override mints an event for a test order');
T::same('test_override', $override['eligibility'], 'the row records the override');
T::same($override['event_id'], purchaseEventFor($pdo, ['order_id' => 'IMTESTORD', 'status' => 'confirmed', 'payment' => 'cod', 'customer_name' => 'Test order'], $amounts, true)['event_id'], 'a second override reuses the same event');
T::same(null, purchaseEventFor($pdo, ['order_id' => 'IMTESTCXL', 'status' => 'cancelled', 'payment' => 'cod', 'customer_name' => 'Test order'], $amounts, true), 'the override never revives a cancelled order');

T::group('purchase: a released failure can be re-claimed, a sent copy cannot');
T::same(true, purchaseClaimDispatch($pdo, 'IMPUR0001', 'tiktok', 'server'), 'the released tiktok copy is re-claimed for retry');
purchaseRecordDispatch($pdo, 'IMPUR0001', 'tiktok', 'sent', 'accepted', '', 'server');
T::same(false, purchaseClaimDispatch($pdo, 'IMPUR0001', 'tiktok', 'server'), 'once sent, no re-claim');
T::same(false, purchaseClaimDispatch($pdo, 'IMPUR0001', 'meta', 'server'), 'the sent meta copy is never re-claimed');
