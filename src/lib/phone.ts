/**
 * Bangladesh mobile number rules for the checkout field.
 *
 * This mirrors public/api/utils/phone.php so the customer gets an instant hint,
 * but it is ONLY a usability aid. The PHP order endpoint re-decides every
 * submission, so nothing here is a security control and none of it is secret.
 *
 * Deliberately not done: we never truncate extra digits or strip letters to
 * turn a wrong entry into a valid-looking one. 0121223333333 and 013333333333
 * are reported as wrong, not silently repaired.
 */

export const BD_MOBILE_RE = /^01[3-9]\d{8}$/;

const DIGIT_MAP: Record<string, string> = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

export type PhoneReason = '' | 'empty' | 'not_numeric' | 'bad_format';

export interface CanonicalPhone {
  ok: boolean;
  /** 01XXXXXXXXX */
  local: string;
  /** 8801XXXXXXXXX */
  msisdn: string;
  reason: PhoneReason;
}

/** Convert Bengali/Arabic-Indic digits to ASCII. */
export function toAsciiDigits(value: string): string {
  return value.replace(/[০-৯٠-٩]/g, (d) => DIGIT_MAP[d] ?? d);
}

/** Canonicalize a typed or pasted number. Mirrors bdPhoneCanonicalize() in PHP. */
export function canonicalizeBdPhone(raw: string): CanonicalPhone {
  const fail = (reason: PhoneReason): CanonicalPhone => ({ ok: false, local: '', msisdn: '', reason });

  const value = toAsciiDigits(String(raw ?? '')).trim();
  if (value === '') return fail('empty');

  // Separators people actually type; anything else means it was not a number.
  let stripped = value.replace(/[\s\-().]/g, '');
  if (stripped.startsWith('+')) stripped = stripped.slice(1);
  if (stripped === '' || /\D/.test(stripped)) return fail('not_numeric');

  if (stripped.startsWith('00880')) stripped = `0${stripped.slice(5)}`;
  else if (stripped.startsWith('880')) stripped = `0${stripped.slice(3)}`;

  if (!BD_MOBILE_RE.test(stripped)) return fail('bad_format');

  return { ok: true, local: stripped, msisdn: `88${stripped}`, reason: '' };
}

/** Canonical local form, or '' when invalid. */
export function normalizeBdPhone(raw: string): string {
  const result = canonicalizeBdPhone(raw);
  return result.ok ? result.local : '';
}

/**
 * How many digits the customer has typed so far, ignoring separators. Used to
 * decide whether an entry is "complete enough" to be judged — we must not
 * accuse someone of a wrong number while they are still typing.
 */
export function typedDigitCount(raw: string): number {
  const digits = toAsciiDigits(String(raw ?? '')).replace(/\D/g, '');
  if (digits.startsWith('00880')) return digits.length - 4;
  if (digits.startsWith('880')) return digits.length - 2;
  return digits.length;
}

/** A complete BD mobile number is 11 digits in local form. */
export const BD_LOCAL_LENGTH = 11;

export function isPhoneComplete(raw: string): boolean {
  return typedDigitCount(raw) >= BD_LOCAL_LENGTH;
}

/** Structural "looks machine-generated" check. Mirrors the PHP defaults. */
export function hasSuspiciousPattern(local: string, repeatedRun = 7, sequentialRun = 7): boolean {
  if (!BD_MOBILE_RE.test(local)) return false;
  const body = local.slice(3);

  if (repeatedRun > 0 && new RegExp(`(\\d)\\1{${repeatedRun - 1},}`).test(body)) return true;

  if (sequentialRun > 1) {
    let ascending = 1;
    let descending = 1;
    for (let i = 1; i < body.length; i++) {
      const delta = Number(body[i]) - Number(body[i - 1]);
      ascending = delta === 1 ? ascending + 1 : 1;
      descending = delta === -1 ? descending + 1 : 1;
      if (ascending >= sequentialRun || descending >= sequentialRun) return true;
    }
  }

  return false;
}

/** The two required Bangla messages, kept in one place. */
export const PHONE_FORMAT_MESSAGE = 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।';
export const PHONE_BLOCKED_MESSAGE =
  'এই নম্বরটি দিয়ে অর্ডার করা যাচ্ছে না। নম্বরটি যাচাই করুন বা সহায়তার জন্য যোগাযোগ করুন।';

export type PhoneVerdict = 'ok' | 'incomplete' | 'invalid' | 'blocked';

/**
 * Decide what to show beside the field.
 *
 * `eager` is false while the customer is still typing (we stay quiet on an
 * incomplete number) and true on blur or on submit, when a partial entry is a
 * real error worth reporting.
 */
export function evaluatePhoneField(raw: string, eager: boolean): { verdict: PhoneVerdict; message: string } {
  const trimmed = String(raw ?? '').trim();

  if (trimmed === '') {
    return eager
      ? { verdict: 'invalid', message: PHONE_FORMAT_MESSAGE }
      : { verdict: 'incomplete', message: '' };
  }

  const complete = isPhoneComplete(trimmed);
  if (!complete && !eager) return { verdict: 'incomplete', message: '' };

  const canonical = canonicalizeBdPhone(trimmed);
  if (!canonical.ok) return { verdict: 'invalid', message: PHONE_FORMAT_MESSAGE };

  if (hasSuspiciousPattern(canonical.local)) {
    return { verdict: 'blocked', message: PHONE_BLOCKED_MESSAGE };
  }

  return { verdict: 'ok', message: '' };
}
