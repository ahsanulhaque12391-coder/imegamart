import { useI18n, type Lang } from '@/lib/i18n';

/**
 * One formatter for every number a customer reads (prices, counts, ratings).
 * Bangla UI → Bangla digits with South-Asian grouping (৳১,২৯৯ · ১,২৫,০০০);
 * English UI → Latin digits with the same grouping. Identifiers such as phone
 * numbers and order IDs are NOT passed through here.
 *
 * By hand, not with Intl.NumberFormat: getting that ready for its first number took a slow
 * phone about 50 ms, in the middle of the first drawing. format.test.ts compares the two.
 */
export function formatNumber(value: number, lang: Lang = useI18n.getState().lang, fractionDigits = 0): string {
  if (!Number.isFinite(value)) return '';
  // Rounded as it is written (1.005 → 1.01), not as the computer stores it.
  const rounded = Math.round(Number(`${Math.abs(value)}e${fractionDigits}`)) / 10 ** fractionDigits;
  const [whole, fraction = ''] = rounded.toFixed(fractionDigits).split('.');
  const decimals = fraction.replace(/0+$/, '');
  const text = `${value < 0 ? '-' : ''}${whole.replace(/\B(?=(\d\d)+\d$)/g, ',')}${decimals && `.${decimals}`}`;
  return lang === 'bn' ? text.replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[Number(digit)]) : text;
}

export function formatPrice(value: number, lang: Lang = useI18n.getState().lang): string {
  return `৳${formatNumber(Math.round(value * 100) / 100, lang, 2)}`;
}

/** Reactive helpers — re-render when the language changes. */
export function useFormat() {
  const lang = useI18n((s) => s.lang);
  return {
    lang,
    price: (v: number) => formatPrice(v, lang),
    number: (v: number, fractionDigits = 0) => formatNumber(v, lang, fractionDigits),
  };
}

/**
 * A discount is shown only when backed by valid pricing: a positive current
 * price strictly below a recorded original price. Anything else returns 0.
 */
export function getDiscountPercent(price: number, originalPrice?: number | null): number {
  if (!originalPrice || !Number.isFinite(originalPrice) || !Number.isFinite(price)) return 0;
  if (price <= 0 || originalPrice <= price) return 0;
  const pct = Math.round(((originalPrice - price) / originalPrice) * 100);
  return pct >= 1 ? pct : 0;
}

/** Strip decorative emoji from admin-entered headings without altering stored data. */
export function stripEmoji(text: string): string {
  return text
    .replace(/(?:\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|\u{FE0F}|\u{200D})/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
