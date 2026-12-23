<?php
/** The shop's own browsers go to no ad or analytics platform; what the server does about it. */

require_once __DIR__ . '/../../public/api/utils/staff_browser.php';
require_once __DIR__ . '/../../public/api/utils/server_tracking.php';

T::group('staff browser: which cookie means the shop itself');
$sbIs = static function (?string $value): bool {
    unset($_COOKIE['_imm_staff']);
    if ($value !== null) $_COOKIE['_imm_staff'] = $value;
    $is = isStaffBrowser();
    unset($_COOKIE['_imm_staff']);
    return $is;
};
T::same(false, $sbIs(null), 'no cookie: a customer');
T::same(true, $sbIs('1'), 'set at an admin sign-in');
T::same(false, $sbIs((string) (time() + 3600)), 'counted for a day to test the tags');
T::same(true, $sbIs((string) (time() - 60)), 'and the day is over');
T::same(false, $sbIs('x'), 'anything else is no mark');

T::group('staff browser: an order an admin typed in');
$sbOrder = ['customer_phone' => '01712845630', 'customer_name' => 'Rahima Khatun', 'district' => 'ঢাকা', 'total' => 919];
$sbTyped = metaEvent(buildTrackingPayload('Purchase', 'evt-1', $sbOrder));
T::same('phone_call', $sbTyped['action_source'], 'without the customer\'s browser it was not made on the website');
T::same([hash('sha256', '8801712845630')], $sbTyped['user_data']['ph'], 'the customer is still matched by phone');
T::same([], array_values(array_intersect(['fbp', 'fbc', 'external_id', 'client_ip_address', 'client_user_agent'], array_keys($sbTyped['user_data']))), 'and nothing of the shop\'s own browser goes along');
$sbOnline = metaEvent(buildTrackingPayload('Purchase', 'evt-2', $sbOrder + ['user_agent' => 'CustomerPhone/1', 'fbp' => 'fb.1.1.2', 'ttclid' => 'E.C.P']));
T::same('website', $sbOnline['action_source'], 'a customer\'s own order is a website order');
T::same(['fb.1.1.2', false], [$sbOnline['user_data']['fbp'] ?? null, isset($sbOnline['user_data']['ttclid'])], 'with that browser\'s Meta id, and without TikTok\'s');
