<?php
/**
 * Server-side CAPI user data: Meta only matches hashes of its own normal form,
 * so a Bengali city or an unhashed country silently scores as "no match".
 */

require_once __DIR__ . '/../../public/api/utils/server_tracking.php';

T::group('server tracking: city and country in Meta normal form');
T::same('coxsbazar', trackingCityKey("কক্সবাজার"), 'a Bengali district becomes its roman name');
T::same('dhaka', trackingCityKey("ঢাকা"), 'Dhaka maps to dhaka');
T::same('newyork', trackingCityKey('New York'), 'a roman name is just normalised');

$_COOKIE['_imm_uid'] = 'the-confirming-admin';
$p = buildTrackingPayload('Purchase', 'evt-1', ['visitor_id' => 'visitor-123', 'customer_phone' => '01712345678', 'district' => "কুড়িগ্রাম", 'total' => 919]);
unset($_COOKIE['_imm_uid']);
T::same(hash('sha256', 'kurigram'), $p['user_data']['ct'], 'ct is the hash of the roman district');
T::same(hash('sha256', 'bd'), $p['user_data']['country'], 'country is hashed');
T::same(hash('sha256', 'visitor-123'), $p['user_data']['external_id'], 'the visitor id saved at checkout is the external id, not the admin\'s');
T::same(hash('sha256', '8801712345678'), $p['user_data']['ph'], 'the phone is hashed with the 88 prefix');

T::group('server tracking: phones become 8801XXXXXXXXX before hashing');
foreach (['01712345678', '+8801712345678', '8801712345678', '1712345678', '017-1234-5678'] as $raw) {
    T::same('8801712345678', normalizePhoneForTracking($raw), "normalises $raw");
}

T::group('server tracking: shop email is never a customer match key');
T::same('', trackingCustomerEmail('hello@immbd.com'), 'shop mailbox dropped');
T::same('', trackingCustomerEmail('anything@immbd.com'), 'any shop-domain address dropped');
T::same('', trackingCustomerEmail('not-an-email'), 'invalid email dropped');
T::same('rahim@example.com', trackingCustomerEmail(' Rahim@Example.com '), 'real customer email kept, normalised');
T::same(true, trackingIsShopEmailHash(hash('sha256', 'hello@immbd.com')), 'pre-hashed shop email recognised');
$p2 = buildTrackingPayload('Purchase', 'evt-2', ['customer_phone' => '01318736644', 'customer_email' => 'hello@immbd.com', 'total' => 410]);
T::same(false, isset($p2['user_data']['em']), 'purchase payload carries no shop em');
T::same(false, isset($p2['user_data']['ph']), 'purchase payload carries no shop ph');
T::same(410.0, $p2['custom_data']['value'], 'purchase value is order total incl. delivery');
