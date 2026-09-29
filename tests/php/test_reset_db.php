<?php
/**
 * §11 account recovery: verifier storage, role separation, single use,
 * attempt limits, expiry and link-base trust.
 */

require_once __DIR__ . '/../../public/api/utils/reset_tokens.php';

$pdo = testDb();
if ($pdo === null) {
    T::group('reset/db: SKIPPED (no test database available)');
    return;
}

$pdo->exec("DROP TABLE IF EXISTS password_resets");
$pdo->exec("DROP TABLE IF EXISTS site_settings");
$pdo->exec("CREATE TABLE site_settings (setting_key VARCHAR(100) PRIMARY KEY, setting_value MEDIUMTEXT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
resetSchema($pdo);

T::group('reset: the secret is never stored, only a verifier');

$issued = resetIssue($pdo, RESET_ACCOUNT_CUSTOMER, 7, 'victim@example.com');
T::same(64, strlen($issued['token']), 'the URL token is 256 bits of randomness');
T::same(6, strlen($issued['code']), 'the code is six digits');

$row = $pdo->query("SELECT * FROM password_resets ORDER BY id DESC LIMIT 1")->fetch();
T::same(false, strpos(json_encode($row), $issued['token']) !== false,
    'the raw token appears nowhere in the stored row');
T::same(false, strpos(json_encode($row), $issued['code']) !== false,
    'the raw code appears nowhere in the stored row');
T::same(hash('sha256', $issued['token']), $row['token_hash'], 'the token is stored as SHA-256');
T::same(true, strpos((string) $row['code_hash'], '$2y$') === 0 || strpos((string) $row['code_hash'], '$argon') === 0,
    'the low-entropy code gets a slow password hash');

T::group('reset: a challenge is scoped to its account type and purpose');

// The exact attack the spec calls out: a customer token must never reset an admin.
T::same(null, resetFindByToken($pdo, $issued['token'], RESET_ACCOUNT_ADMIN),
    'a customer token is invisible to the admin scope');
T::same(null, resetFindByToken($pdo, $issued['token'], RESET_ACCOUNT_CUSTOMER, RESET_PURPOSE_VERIFY),
    'a password-reset token cannot be used to verify an email');
T::same(true, resetFindByToken($pdo, $issued['token'], RESET_ACCOUNT_CUSTOMER) !== null,
    'it is found in its own scope');

$adminIssued = resetIssue($pdo, RESET_ACCOUNT_ADMIN, 1, 'admin@example.com');
T::same(null, resetFindByToken($pdo, $adminIssued['token'], RESET_ACCOUNT_CUSTOMER),
    'an admin token is invisible to the customer scope');

T::group('reset: garbage and near-miss tokens find nothing');
foreach (['', 'short', str_repeat('a', 64), str_repeat('0', 63), $issued['token'] . 'x'] as $bad) {
    T::same(null, resetFindByToken($pdo, $bad, RESET_ACCOUNT_CUSTOMER), 'a malformed token is rejected');
}

T::group('reset: a challenge can be consumed exactly once');
$found = resetFindByToken($pdo, $issued['token'], RESET_ACCOUNT_CUSTOMER);
T::same(true, resetConsume($pdo, (int) $found['id']), 'the first consumer wins');
T::same(false, resetConsume($pdo, (int) $found['id']), 'a replay loses the race and changes nothing');
T::same(null, resetFindByToken($pdo, $issued['token'], RESET_ACCOUNT_CUSTOMER),
    'a consumed token is no longer findable');

T::group('reset: issuing a new challenge invalidates the previous one');
$first = resetIssue($pdo, RESET_ACCOUNT_CUSTOMER, 9, 'a@example.com');
$second = resetIssue($pdo, RESET_ACCOUNT_CUSTOMER, 9, 'a@example.com');
T::same(null, resetFindByToken($pdo, $first['token'], RESET_ACCOUNT_CUSTOMER),
    'the older link stops working');
T::same(true, resetFindByToken($pdo, $second['token'], RESET_ACCOUNT_CUSTOMER) !== null,
    'only the newest link works');

T::group('reset: codes are attempt-limited, and a wrong guess always costs budget');
$c = resetIssue($pdo, RESET_ACCOUNT_CUSTOMER, 11, 'b@example.com');
$wrong = $c['code'] === '000000' ? '111111' : '000000';
for ($i = 0; $i < 5; $i++) {
    $verdict = resetVerifyCode($pdo, RESET_ACCOUNT_CUSTOMER, 11, $wrong);
    T::same(false, $verdict['ok'], 'a wrong code is rejected (attempt ' . ($i + 1) . ')');
}
// The 6th attempt must find the challenge burnt, even with the RIGHT code.
$afterLimit = resetVerifyCode($pdo, RESET_ACCOUNT_CUSTOMER, 11, $c['code']);
T::same(false, $afterLimit['ok'], 'the correct code no longer works after the limit');
T::same('too_many_attempts', $afterLimit['reason'], 'the reason is the attempt limit');
T::same(null, resetFindByToken($pdo, $c['token'], RESET_ACCOUNT_CUSTOMER),
    'the whole challenge is burnt, link included');

T::group('reset: a correct code within the limit verifies');
$d = resetIssue($pdo, RESET_ACCOUNT_CUSTOMER, 12, 'c@example.com');
resetVerifyCode($pdo, RESET_ACCOUNT_CUSTOMER, 12, '999999');
$good = resetVerifyCode($pdo, RESET_ACCOUNT_CUSTOMER, 12, $d['code']);
T::same(true, $good['ok'], 'the right code verifies after a failed attempt');
T::same(12, (int) $good['row']['account_id'], 'it returns the right account');

T::group('reset: a code for one account never verifies another');
$e1 = resetIssue($pdo, RESET_ACCOUNT_CUSTOMER, 21, 'd@example.com');
resetIssue($pdo, RESET_ACCOUNT_CUSTOMER, 22, 'e@example.com');
T::same(false, resetVerifyCode($pdo, RESET_ACCOUNT_CUSTOMER, 22, $e1['code'])['ok'],
    "account 21's code does not verify account 22");

T::group('reset: expiry is enforced');
$f = resetIssue($pdo, RESET_ACCOUNT_CUSTOMER, 31, 'f@example.com');
$pdo->exec("UPDATE password_resets SET expires_at = (NOW() - INTERVAL 1 MINUTE) WHERE account_id = 31");
T::same(null, resetFindByToken($pdo, $f['token'], RESET_ACCOUNT_CUSTOMER), 'an expired link is rejected');
T::same(false, resetVerifyCode($pdo, RESET_ACCOUNT_CUSTOMER, 31, $f['code'])['ok'], 'an expired code is rejected');

T::group('reset: lifetime is bounded and configurable');
T::same(15, resetLifetimeMinutes($pdo), 'the default lifetime is 15 minutes');
$pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES ('auth_policy', ?)
               ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)")
    ->execute([json_encode(['reset_lifetime_minutes' => 999])]);
T::same(60, resetLifetimeMinutes($pdo), 'an absurd configured lifetime is clamped to 60 minutes');
$pdo->prepare("UPDATE site_settings SET setting_value = ? WHERE setting_key = 'auth_policy'")
    ->execute([json_encode(['reset_lifetime_minutes' => 1])]);
T::same(5, resetLifetimeMinutes($pdo), 'too short a lifetime is clamped up to 5 minutes');

T::group('reset: links are built from a trusted base, never the Host header');
$_SERVER['HTTP_HOST'] = 'attacker.example.com';
$base = resetAppUrl();
T::same(false, strpos($base, 'attacker.example.com') !== false,
    'a poisoned Host header never reaches the link base');
T::same(true, $base === '' || strpos($base, 'https://') === 0,
    'the base is empty or https, never plain http');

T::group('reset: expired rows can be purged');
$pdo->exec("UPDATE password_resets SET expires_at = (NOW() - INTERVAL 10 DAY)");
T::same(true, resetPurge($pdo) > 0, 'old challenges are deleted');
