import { useI18n, type Lang } from '@/lib/i18n';

/**
 * One formatter for every number a customer reads (prices, counts, ratings).
 * Bangla UI → Bangla digits with South-Asian grouping (৳১,২৯৯ · ১,২৫,০০০);
 * English UI → Latin digits with the same grouping. Identifiers such as phone
 * numbers and order IDs are NOT passed through here.
 */
const locales: Record<Lang, string> = { bn: 'bn-BD', en: 'en-IN' };

const formatters = new Map<string, Intl.NumberFormat>();
function nf(lang: Lang, fractionDigits: number) {
  const key = `${lang}:${fractionDigits}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locales[lang], { minimumFractionDigits: 0, maximumFractionDigits: fractionDigits });
    formatters.set(key, f);
  }
  return f;
}

export function formatNumber(value: number, lang: Lang = useI18n.getState().lang, fractionDigits = 0): string {
  if (!Number.isFinite(value)) return '';
  return nf(lang, fractionDigits).format(value);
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
