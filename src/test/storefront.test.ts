import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { translations } from '@/lib/i18n';
import { getDiscountPercent, stripEmoji, formatPrice, formatNumber } from '@/lib/format';
import { normalizeBdWhatsApp, resolveWhatsAppNumber, numberFromWhatsAppUrl } from '@/lib/whatsapp';
import { normalizeBdPhone, BD_MOBILE_RE } from '@/lib/checkoutDraft';
import { summarizeReviews } from '@/hooks/useReviewSummary';
import { availablePaymentMethods } from '@/hooks/useSettings';
import { isLiveEndDate, isFlashSaleLive } from '@/lib/offers';
import { validateDelivery, payableAmount, friendlyOrderError } from '@/components/checkout/CheckoutFields';
import type { Review } from '@/types';

const SRC = path.resolve(__dirname, '..');
const STOREFRONT_DIRS = ['components', 'pages', 'contexts', 'hooks', 'lib'];
const NAMESPACES = 'nav|search|menu|common|status|footer|home|time|hero|trust|support|card|price|rating|toast|product|review|cart|coupon|checkout|fraud|error|shop|track|cookie|whatsapp|lang|misc';

function storefrontFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'admin' || e.name === 'ui' ? [] : storefrontFiles(full);
    return /\.(tsx?|ts)$/.test(e.name) && !full.endsWith('i18n.ts') ? [full] : [];
  });
}

describe('i18n coverage', () => {
  it('every translation key referenced by the storefront exists in Bangla and English', () => {
    const keyRe = new RegExp(`['"\`]((?:${NAMESPACES})\\.[A-Za-z][A-Za-z0-9]*)['"\`]`, 'g');
    const missing = new Set<string>();
    for (const d of STOREFRONT_DIRS) {
      for (const file of storefrontFiles(path.join(SRC, d))) {
        const text = fs.readFileSync(file, 'utf8');
        for (const m of text.matchAll(keyRe)) {
          const key = m[1];
          if (!translations[key]?.bn || !translations[key]?.en) missing.add(`${key} (${path.relative(SRC, file)})`);
        }
      }
    }
    expect([...missing]).toEqual([]);
  });

  it('covers every order status used by tracking and profile pages', () => {
    for (const s of ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'returned']) {
      expect(translations[`track.${s}`]?.bn).toBeTruthy();
    }
  });
});

describe('pricing and formatting', () => {
  it('shows a discount only when the original price is genuinely higher', () => {
    expect(getDiscountPercent(1450, 1800)).toBe(19);
    expect(getDiscountPercent(399, 350)).toBe(0);
    expect(getDiscountPercent(5200, 5200)).toBe(0);
    expect(getDiscountPercent(100, undefined)).toBe(0);
    expect(getDiscountPercent(0, 100)).toBe(0);
  });

  it('formats Bangla prices with Bangla digits and South-Asian grouping', () => {
    expect(formatPrice(1450, 'bn')).toBe('৳১,৪৫০');
    expect(formatPrice(125000, 'bn')).toBe('৳১,২৫,০০০');
    expect(formatPrice(1450, 'en')).toBe('৳1,450');
    expect(formatNumber(4.5, 'bn', 1)).toBe('৪.৫');
  });

  it('strips decorative emoji from admin headings', () => {
    expect(stripEmoji('⭐ ফিচার্ড প্রোডাক্ট')).toBe('ফিচার্ড প্রোডাক্ট');
    expect(stripEmoji('🔥 ট্রেন্ডিং')).toBe('ট্রেন্ডিং');
    expect(stripEmoji('⚡️ অফার')).toBe('অফার');
  });
});

describe('WhatsApp number resolution', () => {
  it('never uses the shipped placeholder number', () => {
    expect(normalizeBdWhatsApp('8801700000000')).toBeNull();
    expect(numberFromWhatsAppUrl('https://wa.me/8801700000000')).toBeNull();
  });

  it('prefers the business contact record, then the branding URL', () => {
    const contact = { phone: '', email: '', address: '', whatsapp: '01318-736644' };
    expect(resolveWhatsAppNumber(contact, 'https://wa.me/8801911111111')).toBe('8801318736644');
    expect(resolveWhatsAppNumber(null, 'https://wa.me/8801911111111')).toBe('8801911111111');
    expect(resolveWhatsAppNumber(null, 'https://wa.me/8801700000000')).toBeNull();
    expect(resolveWhatsAppNumber(undefined, '')).toBeNull();
  });
});

describe('checkout input handling', () => {
  it('normalises Bangladeshi mobile numbers typed in different ways', () => {
    expect(normalizeBdPhone('০১৭১২৩৪৫৬৭৮')).toBe('01712345678');
    expect(normalizeBdPhone('+880 1712-345678')).toBe('01712345678');
    expect(BD_MOBILE_RE.test(normalizeBdPhone('8801712345678'))).toBe(true);
    expect(BD_MOBILE_RE.test(normalizeBdPhone('01212345678'))).toBe(false);
  });

  it('validates each delivery field separately', () => {
    const t = (k: string) => k;
    expect(validateDelivery({ name: '', phone: '123', district: '', address: ' ' }, t)).toEqual({
      name: 'error.nameRequired', phone: 'error.phoneInvalid', district: 'error.districtRequired', address: 'error.addressRequired',
    });
    expect(validateDelivery({ name: 'রহিম', phone: '০১৭১২৩৪৫৬৭৮', district: 'ঢাকা', address: 'বাসা ১, রোড ২' }, t)).toEqual({});
  });

  it('labels totals as excluding delivery until the charge is known', () => {
    expect(payableAmount({ subtotal: 1000, delivery: null, district: '', deliveryKnown: true })).toEqual({ includesDelivery: false, amount: 1000 });
    expect(payableAmount({ subtotal: 1000, delivery: 70, district: 'ঢাকা', deliveryKnown: true })).toEqual({ includesDelivery: true, amount: 1070 });
    expect(payableAmount({ subtotal: 1000, discount: 100, delivery: null, district: 'ঢাকা', deliveryKnown: false })).toEqual({ includesDelivery: false, amount: 900 });
  });

  it('keeps Bangla server errors and replaces technical English ones', () => {
    const t = (k: string) => k;
    expect(friendlyOrderError('অর্ডার তৈরি করতে সমস্যা হয়েছে।', t)).toBe('অর্ডার তৈরি করতে সমস্যা হয়েছে।');
    expect(friendlyOrderError('Failed to fetch', t)).toBe('error.orderFailed');
  });
});

describe('verified data only', () => {
  it('computes rating summaries from approved reviews', () => {
    const reviews = [
      { id: '1', productId: '101', rating: 5 }, { id: '2', productId: '101', rating: 4 }, { id: '3', productId: '103', rating: 4 },
    ] as Review[];
    const s = summarizeReviews(reviews);
    expect(s.get('101')).toEqual({ average: 4.5, count: 2 });
    expect(s.get('103')).toEqual({ average: 4, count: 1 });
    expect(s.get('999')).toBeUndefined();
  });

  it('hides payment methods an admin explicitly disabled', () => {
    expect(availablePaymentMethods({ cod: { enabled: true }, bkash: { enabled: true }, nagad: { enabled: false } })).toEqual(['cod', 'bkash']);
    expect(availablePaymentMethods({})).toEqual(['cod', 'bkash', 'nagad']);
  });

  it('runs a countdown only for a configured, future end date', () => {
    expect(isLiveEndDate(new Date(Date.now() + 60_000).toISOString())).toBe(true);
    expect(isLiveEndDate(new Date(Date.now() - 60_000).toISOString())).toBe(false);
    expect(isLiveEndDate('not a date')).toBe(false);
    expect(isLiveEndDate('')).toBe(false);
    expect(isFlashSaleLive({ title: 'x', endDate: new Date(Date.now() + 60_000).toISOString(), isActive: false })).toBe(false);
  });
});
