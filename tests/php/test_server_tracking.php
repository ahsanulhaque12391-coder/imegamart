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

$_COOKIE['_imm_uid'] = 'visitor-123';
$p = buildTrackingPayload('Purchase', 'evt-1', ['customer_phone' => '01712345678', 'district' => "কুড়িগ্রাম", 'total' => 919]);
unset($_COOKIE['_imm_uid']);
T::same(hash('sha256', 'kurigram'), $p['user_data']['ct'], 'ct is the hash of the roman district');
T::same(hash('sha256', 'bd'), $p['user_data']['country'], 'country is hashed');
T::same(hash('sha256', 'visitor-123'), $p['user_data']['external_id'], 'the browser visitor id is the external id');
T::same(hash('sha256', '8801712345678'), $p['user_data']['ph'], 'the phone is hashed with the 88 prefix');

T::group('server tracking: phones become 8801XXXXXXXXX before hashing');
foreach (['01712345678', '+8801712345678', '8801712345678', '1712345678', '017-1234-5678'] as $raw) {
    T::same('8801712345678', normalizePhoneForTracking($raw), "normalises $raw");
}
