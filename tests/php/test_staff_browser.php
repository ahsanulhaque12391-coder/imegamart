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

T::group('robots are no customers');
$sbRobot = static function (string $agent): bool {
    $_SERVER['HTTP_USER_AGENT'] = $agent;
    $is = isRobot();
    unset($_SERVER['HTTP_USER_AGENT']);
    return $is;
};
foreach ([
    'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36' => 'the phone test of PageSpeed',
    'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' => 'Googlebot',
    'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)' => 'Bing',
    'Mozilla/5.0 (Linux; Android 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36 (compatible; Bytespider; spider-feedback@bytedance.com)' => 'Bytespider',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/143.0.0.0 Safari/537.36' => 'a browser without a screen',
] as $sbAgent => $sbName) {
    T::same(true, $sbRobot($sbAgent), $sbName);
}
foreach ([
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36' => 'Chrome on a phone',
    'Mozilla/5.0 (Linux; Android 13; CUBOT NOTE 21 Build/TP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/540.0.0.0;]' => 'a Cubot phone in the Facebook app',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 [Pinterest/iOS]' => 'the Pinterest app',
    '' => 'no name at all',
] as $sbAgent => $sbName) {
    T::same(false, $sbRobot($sbAgent), $sbName);
}

T::group('staff browser: an order an admin typed in');
$sbOrder = ['customer_phone' => '01712845630', 'customer_name' => 'Rahima Khatun', 'district' => 'ঢাকা', 'total' => 919];
$sbTyped = metaEvent(buildTrackingPayload('Purchase', 'evt-1', $sbOrder));
T::same('phone_call', $sbTyped['action_source'], 'without the customer\'s browser it was not made on the website');
T::same([hash('sha256', '8801712845630')], $sbTyped['user_data']['ph'], 'the customer is still matched by phone');
T::same([], array_values(array_intersect(['fbp', 'fbc', 'external_id', 'client_ip_address', 'client_user_agent'], array_keys($sbTyped['user_data']))), 'and nothing of the shop\'s own browser goes along');
$sbOnline = metaEvent(buildTrackingPayload('Purchase', 'evt-2', $sbOrder + ['user_agent' => 'CustomerPhone/1', 'fbp' => 'fb.1.1.2', 'ttclid' => 'E.C.P']));
T::same('website', $sbOnline['action_source'], 'a customer\'s own order is a website order');
T::same(['fb.1.1.2', false], [$sbOnline['user_data']['fbp'] ?? null, isset($sbOnline['user_data']['ttclid'])], 'with that browser\'s Meta id, and without TikTok\'s');
