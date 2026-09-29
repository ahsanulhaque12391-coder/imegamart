<?php
/**
 * §12 admin TOTP MFA: RFC correctness, encrypted seeds, enrollment gating,
 * replay rejection, attempt lockout and single-use recovery codes.
 */

require_once __DIR__ . '/../../public/api/utils/admin_mfa.php';

T::group('mfa: base32 round-trips (what authenticator apps consume)');
foreach (['', 'a', 'ab', 'abc', 'abcd', 'abcde', '12345678901234567890'] as $raw) {
    T::same($raw, mfaBase32Decode(mfaBase32Encode($raw)), 'round-trip: ' . strlen($raw) . ' bytes');
}
T::same('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', mfaBase32Encode('12345678901234567890'),
    'the RFC 4226 test seed encodes to the documented base32');

T::group('mfa: TOTP matches the RFC 6238 SHA-1 test vectors');
// Appendix B of RFC 6238, seed "12345678901234567890" (SHA-1, 8 digits there;
// we take the low 6, which is what a 6-digit authenticator shows).
$seed = mfaBase32Encode('12345678901234567890');
$vectors = [
    59          => '287082',
    1111111109  => '081804',
    1111111111  => '050471',
    1234567890  => '005924',
    2000000000  => '279037',
];
foreach ($vectors as $time => $expected) {
    T::same($expected, mfaTotp($seed, $time), "RFC 6238 vector at t=$time");
}

T::group('mfa: the drift window accepts one step either side, and no more');
$now = 1111111111;
T::same(mfaCurrentStep($now), mfaMatchStep($seed, mfaTotp($seed, $now), $now), 'the current step matches');
T::same(mfaCurrentStep($now) - 1, mfaMatchStep($seed, mfaTotp($seed, $now - MFA_PERIOD), $now), 'one step back matches');
T::same(mfaCurrentStep($now) + 1, mfaMatchStep($seed, mfaTotp($seed, $now + MFA_PERIOD), $now), 'one step forward matches');
T::same(null, mfaMatchStep($seed, mfaTotp($seed, $now - 3 * MFA_PERIOD), $now), 'three steps back is rejected');
T::same(null, mfaMatchStep($seed, mfaTotp($seed, $now + 3 * MFA_PERIOD), $now), 'three steps forward is rejected');
foreach (['', '12345', '1234567', 'abcdef', '000000'] as $junk) {
    if ($junk === mfaTotp($seed, $now)) continue;
    T::same(null, mfaMatchStep($seed, $junk, $now), "malformed or wrong code rejected: '$junk'");
}

T::group('mfa: the seed is encrypted at rest and authenticated');
$cipher = mfaEncrypt('MYSECRETSEED1234');
T::same(false, strpos($cipher, 'MYSECRETSEED1234') !== false, 'the plaintext seed is not in the ciphertext');
T::same('MYSECRETSEED1234', mfaDecrypt($cipher), 'it decrypts back');
// Flip a byte in the ciphertext body; the HMAC must reject it.
$raw = base64_decode($cipher, true);
$raw[strlen($raw) - 1] = chr(ord($raw[strlen($raw) - 1]) ^ 0xFF);
T::same(null, mfaDecrypt(base64_encode($raw)), 'a tampered ciphertext is refused, not silently decrypted');
T::same(null, mfaDecrypt('not-base64-at-all'), 'garbage input returns null');

$pdo = testDb();
if ($pdo === null) {
    T::group('mfa/db: SKIPPED (no test database available)');
    return;
}
$pdo->exec("DROP TABLE IF EXISTS admin_mfa");
$pdo->exec("DROP TABLE IF EXISTS admin_mfa_recovery");
mfaSchema($pdo);

T::group('mfa/db: enrollment is not active until one live code proves it');
$enroll = mfaBeginEnrollment($pdo, 1, 'admin@example.com');
T::same(true, strlen($enroll['secret']) >= 32, 'a 160-bit secret is issued');
T::same(true, strpos($enroll['otpauth'], 'otpauth://totp/') === 0, 'an otpauth URI is produced');

$status = mfaStatus($pdo, 1);
T::same(false, $status['enrolled'], 'a pending enrollment does not count as enrolled');
T::same(false, mfaRequired($pdo, 1), 'MFA is not yet required, so nobody is locked out mid-setup');

T::group('mfa/db: the stored seed is never plaintext');
$stored = $pdo->query("SELECT secret_enc FROM admin_mfa WHERE admin_id = 1")->fetch();
T::same(false, strpos((string) $stored['secret_enc'], $enroll['secret']) !== false,
    'the base32 seed does not appear in the stored column');

T::group('mfa/db: a wrong code never completes enrollment');
T::same(false, mfaVerify($pdo, 1, '000000', true)['ok'], 'a wrong code is refused');
T::same(false, mfaStatus($pdo, 1)['enrolled'], 'and enrollment stays pending');

T::group('mfa/db: the right code completes enrollment');
$code = mfaTotp($enroll['secret']);
T::same(true, mfaVerify($pdo, 1, $code, true)['ok'], 'a live code completes enrollment');
T::same(true, mfaStatus($pdo, 1)['enrolled'], 'the account is now enrolled');
T::same(true, mfaRequired($pdo, 1), 'MFA is now required for this admin');

T::group('mfa/db: the same code cannot be replayed');
$replay = mfaVerify($pdo, 1, $code);
T::same(false, $replay['ok'], 'replaying the same step is refused');
T::same('code_reused', $replay['reason'], 'the reason names the replay');

T::group('mfa/db: repeated wrong codes lock the factor, then a recovery code clears it');
mfaBeginEnrollment($pdo, 2, 'two@example.com');
$secret2 = mfaBeginEnrollment($pdo, 2, 'two@example.com')['secret'];
mfaVerify($pdo, 2, mfaTotp($secret2), true);
for ($i = 0; $i < MFA_MAX_ATTEMPTS; $i++) {
    mfaVerify($pdo, 2, '000000');
}
T::same('locked', mfaVerify($pdo, 2, '000000')['reason'], 'the factor locks after the attempt limit');
T::same(true, mfaStatus($pdo, 2)['locked'], 'the status reports the lock');

$recovery = mfaIssueRecoveryCodes($pdo, 2, 4);
T::same(4, count($recovery), 'four recovery codes are issued');
T::same(4, mfaStatus($pdo, 2)['recoveryRemaining'], 'all four are available');

T::group('mfa/db: recovery codes are hashed, single-use, and unlock the factor');
$storedCodes = $pdo->query("SELECT code_hash FROM admin_mfa_recovery WHERE admin_id = 2")->fetchAll();
foreach ($storedCodes as $row) {
    T::same(false, in_array($row['code_hash'], $recovery, true), 'no recovery code is stored in the clear');
}
T::same(false, mfaUseRecoveryCode($pdo, 2, 'AAAAA-BBBBB'), 'an invented recovery code is refused');
T::same(true, mfaUseRecoveryCode($pdo, 2, $recovery[0]), 'a real recovery code is accepted');
T::same(false, mfaUseRecoveryCode($pdo, 2, $recovery[0]), 'the same recovery code cannot be reused');
T::same(3, mfaStatus($pdo, 2)['recoveryRemaining'], 'one code is consumed');
T::same(false, mfaStatus($pdo, 2)['locked'], 'recovery cleared the lockout');

T::group('mfa/db: one admin cannot use another admin recovery code');
T::same(false, mfaUseRecoveryCode($pdo, 1, $recovery[1]), "admin 2's code does not work for admin 1");

T::group('mfa/db: reissuing recovery codes retires the old printout');
$fresh = mfaIssueRecoveryCodes($pdo, 2, 4);
T::same(false, mfaUseRecoveryCode($pdo, 2, $recovery[2]), 'an old unused code stops working');
T::same(true, mfaUseRecoveryCode($pdo, 2, $fresh[0]), 'a newly issued code works');

T::group('mfa/db: an unenrolled admin is not required to present a factor');
T::same(false, mfaRequired($pdo, 999), 'an admin with no MFA row is not gated');
T::same('not_enrolled', mfaVerify($pdo, 999, '123456')['reason'], 'verification reports not enrolled');
