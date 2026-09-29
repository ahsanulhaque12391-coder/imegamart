<?php
/** Canonicalization + suspicious-pattern rules (the authoritative copy). */

require_once __DIR__ . '/../../public/api/utils/phone.php';

T::group('phone: accepted input shapes all canonicalize to one form');

foreach ([
    '01712345670'        => 'plain local',
    '+8801712345670'     => 'international with +',
    '008801712345670'    => 'international with 00',
    '8801712345670'      => 'country code, no +',
    '017 1234 5670'      => 'spaces',
    '017-1234-5670'      => 'hyphens',
    '(017) 1234-5670'    => 'parentheses',
    ' 01712345670 '      => 'surrounding whitespace',
    '০১৭১২৩৪৫৬৭০'        => 'Bengali digits',
    '+৮৮০১৭১২৩৪৫৬৭০'     => 'Bengali digits with country code',
] as $input => $label) {
    $result = bdPhoneCanonicalize($input);
    T::same('01712345670', $result['local'], "$label -> local");
    T::same('8801712345670', $result['msisdn'], "$label -> msisdn");
}

T::group('phone: invalid input is reported, never repaired');

// The two examples named in the requirements.
$long = bdPhoneCanonicalize('0121223333333');
T::same(false, $long['ok'], '0121223333333 is rejected');
T::same('', $long['local'], '0121223333333 is not truncated into a valid number');

$twelve = bdPhoneCanonicalize('013333333333');
T::same(false, $twelve['ok'], '013333333333 is rejected');
T::same('', $twelve['local'], '013333333333 is not truncated into a valid number');

foreach ([
    ''                => 'empty',
    '   '             => 'whitespace only',
    '0171234567'      => '10 digits (one short)',
    '017123456701'    => '12 digits (one long)',
    '01212345670'     => 'operator prefix 012 is not issued',
    '02112345670'     => 'does not start with 01',
    '01a12345670'     => 'letters are not stripped away',
    'abcdefghijk'     => 'all letters',
    '01712345670x'    => 'trailing letter',
    '+9171234567890'  => 'a different country',
] as $input => $label) {
    T::same(false, bdPhoneCanonicalize($input)['ok'], "rejects: $label");
}

T::group('phone: every issued operator prefix is accepted');
foreach (['013', '014', '015', '016', '017', '018', '019'] as $prefix) {
    T::same(true, bdPhoneCanonicalize($prefix . '12345670')['ok'], "prefix $prefix accepted");
}
foreach (['010', '011', '012'] as $prefix) {
    T::same(false, bdPhoneCanonicalize($prefix . '12345670')['ok'], "prefix $prefix rejected");
}

T::group('phone: a local number starting 018 is not mangled by the 880 rule');
$eighteen = bdPhoneCanonicalize('01880123456');
T::same(true, $eighteen['ok'], '01880123456 is a valid 018 number');
T::same('01880123456', $eighteen['local'], '01880123456 keeps all 11 digits');

T::group('phone: structural suspicion flags patterns, not people');

T::same('repeated_digits', bdPhoneSuspiciousPattern('01711111111'),
    '01711111111 (the documented example) matches the repeated-digit rule');
T::same('sequential_digits', bdPhoneSuspiciousPattern('01712345678'),
    'a long ascending run is flagged');
T::same('sequential_digits', bdPhoneSuspiciousPattern('01987654321'),
    'a long descending run is flagged');

// Ordinary numbers must not be caught: a false positive blocks a real sale.
// NB: 01712345670 is deliberately NOT in this list — 1234567 is a 7-digit
// ascending run, so it is correctly flagged as sequential.
foreach (['01712845630', '01819384756', '01533221100', '01611224488', '01745001200'] as $ordinary) {
    T::same('', bdPhoneSuspiciousPattern($ordinary), "$ordinary is not flagged");
}

T::same('configured_number', bdPhoneSuspiciousPattern('01712845630', [
    'blocked_numbers' => ['+8801712845630'],
]), 'an admin-configured number is matched in any input format');

T::group('phone: the required Bangla messages are exact');
T::same('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।', bdPhoneFormatMessage(), 'wrong-format message');
T::same(
    'এই নম্বরটি দিয়ে অর্ডার করা যাচ্ছে না। নম্বরটি যাচাই করুন বা সহায়তার জন্য যোগাযোগ করুন।',
    bdPhoneSuspiciousMessage(),
    'suspicious-pattern message'
);
