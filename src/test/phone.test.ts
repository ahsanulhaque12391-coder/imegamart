import { describe, it, expect } from 'vitest';
import {
  canonicalizeBdPhone,
  normalizeBdPhone,
  evaluatePhoneField,
  hasSuspiciousPattern,
  isPhoneComplete,
  typedDigitCount,
  PHONE_FORMAT_MESSAGE,
  PHONE_BLOCKED_MESSAGE,
} from '@/lib/phone';

// These mirror tests/php/test_phone.php. The browser copy is a usability aid;
// the PHP gate is authoritative, so both must agree on every verdict.
describe('phone canonicalization', () => {
  it('accepts every shape a customer might type or paste', () => {
    for (const input of [
      '01712345670',
      '+8801712345670',
      '008801712345670',
      '8801712345670',
      '017 1234 5670',
      '017-1234-5670',
      '(017) 1234-5670',
      ' 01712345670 ',
      '০১৭১২৩৪৫৬৭০',
      '+৮৮০১৭১২৩৪৫৬৭০',
    ]) {
      const result = canonicalizeBdPhone(input);
      expect(result.ok, input).toBe(true);
      expect(result.local, input).toBe('01712345670');
      expect(result.msisdn, input).toBe('8801712345670');
    }
  });

  it('reports the documented bad examples instead of repairing them', () => {
    // Silently truncating either of these would manufacture a valid number
    // that the customer never typed.
    expect(canonicalizeBdPhone('0121223333333').ok).toBe(false);
    expect(canonicalizeBdPhone('0121223333333').local).toBe('');
    expect(canonicalizeBdPhone('013333333333').ok).toBe(false);
    expect(canonicalizeBdPhone('013333333333').local).toBe('');
  });

  it('rejects malformed input without stripping letters away', () => {
    for (const bad of ['', '   ', '0171234567', '017123456701', '01212345670',
      '02112345670', '01a12345670', 'abcdefghijk', '01712345670x', '+9171234567890']) {
      expect(canonicalizeBdPhone(bad).ok, bad).toBe(false);
    }
  });

  it('accepts only the operator prefixes actually issued', () => {
    for (const p of ['013', '014', '015', '016', '017', '018', '019']) {
      expect(canonicalizeBdPhone(`${p}12345670`).ok, p).toBe(true);
    }
    for (const p of ['010', '011', '012']) {
      expect(canonicalizeBdPhone(`${p}12345670`).ok, p).toBe(false);
    }
  });

  it('does not mangle an 018 number with the 880 country-code rule', () => {
    expect(canonicalizeBdPhone('01880123456').local).toBe('01880123456');
  });

  it('normalizeBdPhone returns the canonical form or an empty string', () => {
    expect(normalizeBdPhone('+8801712345670')).toBe('01712345670');
    expect(normalizeBdPhone('013333333333')).toBe('');
  });
});

describe('typed length, for deciding when to judge', () => {
  it('counts local digits regardless of the prefix form', () => {
    expect(typedDigitCount('0171234')).toBe(7);
    expect(typedDigitCount('+880171234')).toBe(7);
    expect(typedDigitCount('017 1234 5670')).toBe(11);
    expect(typedDigitCount('০১৭১২৩৪')).toBe(7);
  });

  it('treats 11 local digits as complete', () => {
    expect(isPhoneComplete('0171234')).toBe(false);
    expect(isPhoneComplete('01712345670')).toBe(true);
    expect(isPhoneComplete('+8801712345670')).toBe(true);
  });
});

describe('suspicious structure', () => {
  it('flags the documented repeated and sequential examples', () => {
    expect(hasSuspiciousPattern('01711111111')).toBe(true);
    expect(hasSuspiciousPattern('01712345678')).toBe(true);
    expect(hasSuspiciousPattern('01987654321')).toBe(true);
  });

  it('leaves ordinary numbers alone — a false positive blocks a real sale', () => {
    for (const ordinary of ['01712845630', '01819384756', '01533221100', '01611224488']) {
      expect(hasSuspiciousPattern(ordinary), ordinary).toBe(false);
    }
  });
});

describe('field verdict', () => {
  it('stays silent while an incomplete number is still being typed', () => {
    // Accusing someone mid-entry is the failure mode we must avoid.
    for (const partial of ['0', '01', '017', '01712', '0171234567']) {
      expect(evaluatePhoneField(partial, false).verdict, partial).toBe('incomplete');
      expect(evaluatePhoneField(partial, false).message, partial).toBe('');
    }
  });

  it('judges a partial number once the field is blurred or submitted', () => {
    expect(evaluatePhoneField('0171234567', true).verdict).toBe('invalid');
    expect(evaluatePhoneField('0171234567', true).message).toBe(PHONE_FORMAT_MESSAGE);
    expect(evaluatePhoneField('', true).message).toBe(PHONE_FORMAT_MESSAGE);
  });

  it('judges a complete-but-wrong number immediately, without waiting for blur', () => {
    expect(evaluatePhoneField('013333333333', false).verdict).toBe('invalid');
    expect(evaluatePhoneField('0121223333333', false).verdict).toBe('invalid');
  });

  it('uses the exact required Bangla wording', () => {
    expect(PHONE_FORMAT_MESSAGE).toBe('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।');
    expect(PHONE_BLOCKED_MESSAGE).toBe(
      'এই নম্বরটি দিয়ে অর্ডার করা যাচ্ছে না। নম্বরটি যাচাই করুন বা সহায়তার জন্য যোগাযোগ করুন।',
    );
    expect(evaluatePhoneField('01711111111', false).message).toBe(PHONE_BLOCKED_MESSAGE);
  });

  it('passes an ordinary complete number', () => {
    expect(evaluatePhoneField('01712845630', true).verdict).toBe('ok');
    expect(evaluatePhoneField('+8801712845630', true).verdict).toBe('ok');
    expect(evaluatePhoneField('01712845630', true).message).toBe('');
  });

  it('handles a pasted international number without a spurious warning', () => {
    expect(evaluatePhoneField('+880 1712-845630', false).verdict).toBe('ok');
  });
});
