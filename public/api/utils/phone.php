<?php
/**
 * Canonical Bangladesh mobile number handling — the authoritative copy.
 *
 * src/lib/phone.ts mirrors these rules for inline checkout hints, but the
 * browser copy is a usability aid only: every order request is re-decided here.
 *
 * Deliberate non-goals:
 *  - We never truncate extra digits or strip letters to manufacture a valid
 *    number. 0121223333333 and 013333333333 are rejected, not repaired.
 *  - A valid format proves nothing about whether the SIM is active or belongs
 *    to the buyer. Without OTP or a carrier lookup we cannot know that.
 */

/** Operator prefixes currently issued in Bangladesh: 013-019. */
const BD_MOBILE_PATTERN = '/^01[3-9]\d{8}$/';

/** Map Bengali (০-৯) and Arabic-Indic (٠-٩) digits to ASCII. */
function bdPhoneAsciiDigits(string $value): string
{
    static $map = [
        '০' => '0', '১' => '1', '২' => '2', '৩' => '3', '৪' => '4',
        '৫' => '5', '৬' => '6', '৭' => '7', '৮' => '8', '৯' => '9',
        '٠' => '0', '١' => '1', '٢' => '2', '٣' => '3', '٤' => '4',
        '٥' => '5', '٦' => '6', '٧' => '7', '٨' => '8', '٩' => '9',
    ];
    return strtr($value, $map);
}

/**
 * Canonicalize a typed/pasted number.
 *
 * @return array{ok:bool, local:string, msisdn:string, reason:string}
 *   local  = 01XXXXXXXXX (what we store and show)
 *   msisdn = 8801XXXXXXXXX (what the SMS provider expects)
 *   reason = '' | 'empty' | 'not_numeric' | 'bad_format'
 */
function bdPhoneCanonicalize(string $raw): array
{
    $fail = static function (string $reason): array {
        return ['ok' => false, 'local' => '', 'msisdn' => '', 'reason' => $reason];
    };

    $value = trim(bdPhoneAsciiDigits($raw));
    if ($value === '') {
        return $fail('empty');
    }

    // Formatting humans actually type. Anything else (letters, punctuation that
    // is not separator-like) means the input was not a phone number at all.
    $stripped = preg_replace('/[\s\-()\.]/u', '', $value);
    if ($stripped === null) {
        return $fail('not_numeric');
    }
    if (strncmp($stripped, '+', 1) === 0) {
        $stripped = substr($stripped, 1);
    }
    if ($stripped === '' || preg_match('/\D/', $stripped)) {
        return $fail('not_numeric');
    }

    // Recognised Bangladesh country-code forms, longest prefix first.
    if (strncmp($stripped, '00880', 5) === 0) {
        $stripped = '0' . substr($stripped, 5);
    } elseif (strncmp($stripped, '880', 3) === 0) {
        $stripped = '0' . substr($stripped, 3);
    }

    if (!preg_match(BD_MOBILE_PATTERN, $stripped)) {
        return $fail('bad_format');
    }

    return [
        'ok' => true,
        'local' => $stripped,
        'msisdn' => '88' . $stripped,
        'reason' => '',
    ];
}

/** Convenience: canonical local form, or '' when the input is not valid. */
function bdPhoneLocal(string $raw): string
{
    $result = bdPhoneCanonicalize($raw);
    return $result['ok'] ? $result['local'] : '';
}

/**
 * Structural "looks machine-generated" heuristics on the 11-digit local number.
 * These describe the digits only — they are NOT evidence of fraud, and must
 * never cause a permanent blacklist.
 *
 * @return string '' when nothing matched, otherwise a short rule name.
 */
function bdPhoneSuspiciousPattern(string $local, array $config = []): string
{
    if (!preg_match(BD_MOBILE_PATTERN, $local)) {
        return '';
    }

    // The subscriber part, i.e. everything after the 01X operator prefix.
    $body = substr($local, 3);

    $repeatRun = isset($config['repeated_digit_run']) ? (int) $config['repeated_digit_run'] : 7;
    if ($repeatRun > 0 && preg_match('/(\d)\1{' . ($repeatRun - 1) . ',}/', $body)) {
        return 'repeated_digits';
    }

    $seqRun = isset($config['sequential_run']) ? (int) $config['sequential_run'] : 7;
    if ($seqRun > 0 && bdPhoneHasSequentialRun($body, $seqRun)) {
        return 'sequential_digits';
    }

    foreach (($config['blocked_numbers'] ?? []) as $blocked) {
        if (is_string($blocked) && bdPhoneLocal($blocked) === $local) {
            return 'configured_number';
        }
    }

    return '';
}

/** True when $digits contains an ascending or descending run of >= $minRun. */
function bdPhoneHasSequentialRun(string $digits, int $minRun): bool
{
    $length = strlen($digits);
    if ($minRun <= 1 || $length < $minRun) {
        return false;
    }

    $ascending = 1;
    $descending = 1;
    for ($i = 1; $i < $length; $i++) {
        $delta = (int) $digits[$i] - (int) $digits[$i - 1];
        $ascending = $delta === 1 ? $ascending + 1 : 1;
        $descending = $delta === -1 ? $descending + 1 : 1;
        if ($ascending >= $minRun || $descending >= $minRun) {
            return true;
        }
    }

    return false;
}

/** Bangla message shown inline on the phone field for a malformed number. */
function bdPhoneFormatMessage(): string
{
    return 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।';
}

/** Bangla message for a format-valid number matching a configured pattern. */
function bdPhoneSuspiciousMessage(): string
{
    return 'এই নম্বরটি দিয়ে অর্ডার করা যাচ্ছে না। নম্বরটি যাচাই করুন বা সহায়তার জন্য যোগাযোগ করুন।';
}
