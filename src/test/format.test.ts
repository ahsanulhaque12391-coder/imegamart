import { describe, expect, it } from 'vitest';
import { formatNumber, formatPrice } from '@/lib/format';

describe('numbers a customer reads', () => {
  it("are written as the browser's own formatter writes them", () => {
    const numbers = [0, 1, 9, 12, 99.5, 100, 999, 1000, 1299, 2550, 12345, 99999.99, 125000, 1234567, 12345678.9, 1e9, 4.25, 4.75, 0.05, 0.5, 1.005, -80, -1299.5];
    for (const [lang, locale] of [['en', 'en-IN'], ['bn', 'bn-BD']] as const) {
      for (const digits of [0, 1, 2]) {
        const browser = new Intl.NumberFormat(locale, { maximumFractionDigits: digits });
        for (const n of numbers.filter((x) => x >= 1 || x <= -1 || digits > 0)) expect([n, digits, formatNumber(n, lang, digits)]).toEqual([n, digits, browser.format(n)]);
      }
    }
  });

  it('carry the taka sign as a price', () => {
    expect(formatPrice(125000, 'en')).toBe('৳1,25,000');
    expect(formatPrice(1299, 'bn')).toBe('৳১,২৯৯');
    expect(formatPrice(99.999, 'en')).toBe('৳100');
    expect(formatPrice(Number.NaN, 'en')).toBe('৳');
  });
});
