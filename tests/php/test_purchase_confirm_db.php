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
purchaseSaveContext($pdo, 'IMCONF1', ['fbp' => 'fb.1.1.2', 'client_ip' => '203.0.113.7', 'user_agent' => 'CustomerPhone/1', 'visitor_id' => 'v-1']);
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
T::same(hash('sha256', 'v-1'), $payload['user_data']['external_id'], "the customer's visitor id");

T::group('purchase/confirm: cancelled orders never become purchases');
$pdo->exec("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, subtotal, delivery, discount, total, payment, status)
            VALUES ('IMCONF2', 'x', '01712845631', 'ঢাকা', 'y', 100, 60, 0, 160, 'cod', 'cancelled')");
T::same('', purchaseOnOrderConfirmed($pdo, 'IMCONF2'), 'a cancelled order sends nothing');
T::same('9876.5432', purchaseGaClientId('GA1.1.9876.5432'), 'the GA4 client id comes from the _ga cookie');

T::group('tracking: a returning customer is matched on every event');
$known = trackingKnownCustomer($pdo, 'v-1');
T::same(hash('sha256', '8801712845630'), $known['ph'] ?? null, "the browser's last order supplies the hashed phone");
T::same(hash('sha256', 'kurigram'), $known['ct'] ?? null, 'and the roman district');
T::same([], trackingKnownCustomer($pdo, 'never-ordered'), 'a visitor who never ordered gets nothing');
