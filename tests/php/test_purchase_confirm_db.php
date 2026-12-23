<?php
/**
 * Purchase is sent when the admin confirms an order, never at checkout: the
 * shop phones every customer, and a fake order must not reach the ad platforms.
 * No tracking_config exists here, so every platform is "not configured" and its
 * claim is released — nothing goes over the network.
 */

require_once __DIR__ . '/../../public/api/utils/guard_schema.php';
require_once __DIR__ . '/../../public/api/utils/order_workflow.php';
require_once __DIR__ . '/../../public/api/utils/server_tracking.php';

$pdo = testDb();
if ($pdo === null) {
    T::group('purchase/confirm: SKIPPED (no test database available)');
    return;
}
testResetSchema($pdo);
orderWorkflowSchema($pdo);
$pdo->exec("DROP TABLE IF EXISTS purchase_events");
$pdo->exec("DROP TABLE IF EXISTS purchase_event_dispatch");
$pdo->exec("DROP TABLE IF EXISTS purchase_context");
$pdo->exec("DELETE FROM site_settings WHERE setting_key = 'tracking_config'");

$pdo->prepare(
    "INSERT INTO orders (order_id, customer_name, customer_phone, district, address, subtotal, delivery, discount, total, payment, status)
     VALUES ('IMCONF1', 'রহিম উদ্দিন', '01712845630', 'কুড়িগ্রাম', 'বাসা ১২', 799, 120, 0, 919, 'cod', 'pending')"
)->execute();
purchaseSaveContext($pdo, 'IMCONF1', ['fbp' => 'fb.1.1.2', 'client_ip' => '203.0.113.7', 'user_agent' => 'CustomerPhone/1', 'visitor_id' => 'visitor-1']);
$events = static fn (): int => (int) $pdo->query("SELECT COUNT(*) FROM purchase_events WHERE order_id = 'IMCONF1'")->fetchColumn();

T::group('purchase/confirm: a placed order is not a purchase');
T::same('', purchaseOnOrderConfirmed($pdo, 'IMCONF1'), 'nothing is sent while the order waits for the call');
T::same(0, $events(), 'no purchase identity is minted at checkout');

T::group('purchase/confirm: confirmation sends it once');
$pdo->exec("UPDATE orders SET status = 'confirmed' WHERE order_id = 'IMCONF1'");
$first = purchaseOnOrderConfirmed($pdo, 'IMCONF1');
T::ok($first !== '', 'confirming the order mints the purchase');
T::same($first, purchaseOnOrderConfirmed($pdo, 'IMCONF1'), 'confirming again reuses the same event, never a second purchase');
T::same(1, $events(), 'exactly one purchase row');
T::same(0, (int) $pdo->query("SELECT COUNT(*) FROM purchase_event_dispatch WHERE order_id = 'IMCONF1'")->fetchColumn(),
    'an unconfigured platform is released so it can still be sent later');

T::group('purchase/confirm: the customer, not the admin, is attributed');
$ctx = purchaseContext($pdo, 'IMCONF1');
$payload = buildTrackingPayload('Purchase', $first, ['customer_phone' => '01712845630'] + $ctx);
T::same('203.0.113.7', $payload['user_data']['client_ip_address'], "the customer's checkout IP, not the admin's");
T::same('CustomerPhone/1', $payload['user_data']['client_user_agent'], "the customer's browser");
T::same(hash('sha256', 'visitor-1'), $payload['user_data']['external_id'], "the customer's visitor id");

T::group('purchase/confirm: cancelled orders never become purchases');
$pdo->exec("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, subtotal, delivery, discount, total, payment, status)
            VALUES ('IMCONF2', 'x', '01712845631', 'ঢাকা', 'y', 100, 60, 0, 160, 'cod', 'cancelled')");
T::same('', purchaseOnOrderConfirmed($pdo, 'IMCONF2'), 'a cancelled order sends nothing');
T::same('9876.5432', purchaseGaClientId('GA1.1.9876.5432'), 'the GA4 client id comes from the _ga cookie');
T::same('1794426480', purchaseGaSessionId(['_ga' => 'GA1.1.9876.5432', '_ga_8FT8N01G1W' => 'GS1.1.1794426480.1.1.1794426500.0.0.0']), 'GA4 session id, old cookie format');
T::same('1794426480', purchaseGaSessionId(['_ga_8FT8N01G1W' => 'GS2.1.s1794426480$o1$g1$t1794426500$j60$l0$h0']), 'GA4 session id, new cookie format');
T::same('', purchaseGaSessionId(['_ga' => 'GA1.1.9876.5432', '_ga_X' => 'junk"; DROP']), 'no session cookie, or a malformed one, gives nothing');
purchaseSaveContext($pdo, 'IMCONF2', ['ga_session_id' => '1794426480']);
$ctx2 = purchaseContext($pdo, 'IMCONF2');
T::same('1794426480', $ctx2['ga_session_id'] ?? null, 'the session id is kept for the confirmation-time purchase');
T::ok(abs(time() - (int) $ctx2['created_ts']) < 120, 'and the checkout time reads back as a correct unix time');

T::group('tracking: a returning customer is matched on every event');
$known = trackingKnownCustomer($pdo, 'visitor-1');
T::same(hash('sha256', '8801712845630'), $known['ph'] ?? null, "the browser's last order supplies the hashed phone");
T::same(hash('sha256', 'kurigram'), $known['ct'] ?? null, 'and the roman district');
T::same([], trackingKnownCustomer($pdo, 'never-ordered'), 'a visitor who never ordered gets nothing');
T::same([], trackingKnownCustomer($pdo, ''), 'and so does one without an id');

T::group('tracking: the shop numbers are never a customer match key');
T::same(true, trackingIsShopPhone('01775242690'), 'hotline, local format');
T::same(true, trackingIsShopPhone('+8801775242690'), 'hotline, E.164');
T::same(true, trackingIsShopPhone('01318-736644'), 'WhatsApp number with a dash');
T::same(false, trackingIsShopPhone('01712845630'), 'a real customer number passes');
T::same(true, trackingIsShopPhoneHash(hash('sha256', '8801775242690')), 'Meta-format shop hash recognised');
T::same(true, trackingIsShopPhoneHash(hash('sha256', '+8801318736644')), 'TikTok-format shop hash recognised');
$shopPayload = buildTrackingPayload('Purchase', 'evt-shop', ['customer_phone' => '01775242690', 'customer_name' => 'Test Order']);
T::same(false, isset($shopPayload['user_data']['ph']), 'no ph in the payload for the shop number');

T::group('tracking: known-customer lookup skips test orders');
$pdo->exec("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, subtotal, delivery, discount, total, payment, status)
            VALUES ('IMTESTKNOWN', 'Test Order', '01775242690', 'ঢাকা', 'y', 350, 60, 0, 410, 'cod', 'confirmed')");
purchaseSaveContext($pdo, 'IMTESTKNOWN', ['visitor_id' => 'visitor-test']);
T::same([], trackingKnownCustomer($pdo, 'visitor-test'), 'a browser whose only order is a test order matches nobody');
$pdo->exec("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, subtotal, delivery, discount, total, payment, status)
            VALUES ('IMSHOPNUMBER', 'Rahima Khatun', '+8801318736644', 'ঢাকা', 'y', 350, 60, 0, 410, 'cod', 'confirmed')");
purchaseSaveContext($pdo, 'IMSHOPNUMBER', ['visitor_id' => 'visitor-shop']);
T::same([], trackingKnownCustomer($pdo, 'visitor-shop'), "nor does one whose order is under the shop's own number: no name, no city");

T::group("purchase/confirm: an order under the shop's own number is reported to nobody");
$shopSale = purchaseDispatchOrder($pdo, 'IMSHOPNUMBER');
T::same(['', 'shop_phone'], [$shopSale['event_id'], $shopSale['reason']], 'confirmed, but there is no customer to match');
T::same(0, (int) $pdo->query("SELECT COUNT(*) FROM purchase_events WHERE order_id = 'IMSHOPNUMBER'")->fetchColumn(), 'no purchase identity is minted');

T::group('purchase/confirm: test order blocked by default, override sends');
$blocked = purchaseDispatchOrder($pdo, 'IMTESTKNOWN');
T::same('', $blocked['event_id'], 'no Purchase for a test order by default');
T::same('test_order', $blocked['reason'], 'the reason is reported, not silent');
$sent = purchaseDispatchOrder($pdo, 'IMTESTKNOWN', true, 'admin@example.com');
T::ok($sent['event_id'] !== '', 'the admin override mints the Purchase');
T::same('test_override', $sent['reason'], 'the override is recorded');
T::same('not_configured', $sent['platforms']['meta'] ?? null, 'unconfigured platform reported per-platform');
$again = purchaseDispatchOrder($pdo, 'IMTESTKNOWN', true, 'admin@example.com');
T::same($sent['event_id'], $again['event_id'], 'a second override reuses the same event id');
