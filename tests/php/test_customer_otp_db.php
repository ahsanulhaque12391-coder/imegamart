<?php
/**
 * Customer SMS login codes: hashed storage, single use, per-code attempt limit,
 * resend gap, hourly cap and the per-phone lock after repeated wrong codes.
 */

require_once __DIR__ . '/../../public/api/utils/customer_otp.php';

$pdo = testDb();
if ($pdo === null) {
    T::group('otp/db: SKIPPED (no test database available)');
    return;
}

$pdo->exec("DROP TABLE IF EXISTS customer_otps");
otpSchema($pdo);
$phone = '01712000001';
// Push this phone's rows into the past so the resend gap does not block the next issue.
$age = static function (PDO $pdo, string $phone, int $seconds): void {
    $pdo->prepare("UPDATE customer_otps SET created_at = created_at - INTERVAL $seconds SECOND WHERE phone = ?")->execute([$phone]);
};

T::group('otp: the code is stored only as a slow hash and works once');
$issued = otpIssue($pdo, $phone, '127.0.0.1');
T::same(true, $issued['ok'], 'a code is issued');
T::same(1, preg_match('/^\d{6}$/', $issued['code']), 'the code is six digits');
$row = $pdo->query("SELECT * FROM customer_otps ORDER BY id DESC LIMIT 1")->fetch();
T::same(false, strpos(json_encode($row), $issued['code']) !== false, 'the raw code appears nowhere in the stored row');
T::same(true, otpVerify($pdo, $phone, $issued['code'])['ok'], 'the right code signs in');
T::same('expired', otpVerify($pdo, $phone, $issued['code'])['reason'], 'a used code is refused');

T::group('otp: a resend needs a gap, and only the newest code works');
T::same('wait', otpIssue($pdo, $phone)['reason'], 'an immediate resend is refused');
$age($pdo, $phone, 61);
$first = otpIssue($pdo, $phone);
$age($pdo, $phone, 61);
$second = otpIssue($pdo, $phone);
T::same(true, $first['ok'] && $second['ok'], 'two codes after the gap');
if ($first['code'] !== $second['code']) {
    T::same(false, otpVerify($pdo, $phone, $first['code'])['ok'], 'the older code no longer works');
}
T::same(true, otpVerify($pdo, $phone, $second['code'])['ok'], 'the newest code works');

T::group('otp: five wrong guesses burn a code');
$age($pdo, $phone, 61);
$c = otpIssue($pdo, $phone);
$wrong = $c['code'] === '000000' ? '111111' : '000000';
$reasons = [];
for ($i = 0; $i < 5; $i++) $reasons[] = otpVerify($pdo, $phone, $wrong)['reason'];
T::same(['bad_code', 'bad_code', 'bad_code', 'bad_code', 'too_many_attempts'], $reasons, 'the fifth wrong guess burns it');
T::same(false, otpVerify($pdo, $phone, $c['code'])['ok'], 'even the right code is refused after that');

T::group('otp: hourly send cap per phone');
while ((int) $pdo->query("SELECT COUNT(*) FROM customer_otps WHERE phone = '$phone'")->fetchColumn() < 5) {
    $age($pdo, $phone, 61);
    if (!otpIssue($pdo, $phone)['ok']) break; // never spin if an issue is refused early
}
$age($pdo, $phone, 61);
T::same('limit', otpIssue($pdo, $phone)['reason'], 'the sixth code within an hour is refused');

T::group('otp: ten wrong guesses lock the phone, whatever code is live');
$other = '01712000002';
for ($round = 0; $round < 2; $round++) {
    $age($pdo, $other, 61);
    $c = otpIssue($pdo, $other);
    T::same(true, $c['ok'], 'a code is issued before the lock');
    $wrong = $c['code'] === '000000' ? '111111' : '000000';
    for ($i = 0; $i < 5; $i++) otpVerify($pdo, $other, $wrong);
}
T::same('locked', otpIssue($pdo, $other)['reason'], 'no new code for a locked phone');
T::same('locked', otpVerify($pdo, $other, '123456')['reason'], 'no guessing on a locked phone');
T::same(true, otpLockedFor($pdo, $other) > 0, 'the lock reports a wait');
T::same(0, otpLockedFor($pdo, '01712000003'), 'other phones are not affected');
$age($pdo, $other, 3601);
T::same(0, otpLockedFor($pdo, $other), 'the lock lifts after an hour');

$pdo->exec("DROP TABLE IF EXISTS customer_otps");
