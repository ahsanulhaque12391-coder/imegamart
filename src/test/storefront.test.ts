import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { translationsEn } from '@/lib/translationsEn';
import { translationsBn } from '@/lib/translationsBn';
const translations = Object.fromEntries(Object.keys(translationsEn).map(k => [k, { en: translationsEn[k], bn: translationsBn[k] }]));
import { getDiscountPercent, stripEmoji, formatPrice, formatNumber } from '@/lib/format';
import { normalizeBdWhatsApp, resolveWhatsAppNumber, numberFromWhatsAppUrl } from '@/lib/whatsapp';
import { normalizeBdPhone, BD_MOBILE_RE } from '@/lib/checkoutDraft';
import { summarizeReviews } from '@/hooks/useReviewSummary';
import { availablePaymentMethods } from '@/hooks/useSettings';
import { walletSendAmount, TXN_ID_RE, normalizeTxnId, paymentMethodLabel } from '@/lib/paymentMethods';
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
    // The phone message is the literal Bangla string rather than an i18n key:
    // it must match what orders.php returns byte-for-byte, so a server
    // rejection reads identically to the inline hint.
    expect(validateDelivery({ name: '', phone: '123', area: '', district: '', zone: '', address: ' ' }, t)).toEqual({
      name: 'error.nameRequired',
      phone: 'Enter a valid 11-digit mobile number.',
      district: 'error.districtRequired',
      area: 'error.areaRequired',
      zone: 'error.zoneRequired',
      address: 'error.addressRequired',
    });
    // A thana of the customer's own IS an answer: our table is upazila-level
    // and Bangladesh is not, so a union or bazar has to be writable. The
    // district is what prices it, exactly as order_pricing.php does.
    expect(validateDelivery(
      { name: 'রহিম', phone: '০১৭১২৮৪৫৬৩০', area: 'শ্রীপুর বাজার', district: 'গাজীপুর', zone: 'outside_dhaka', address: 'বাসা ১' }, t,
    )).toEqual({});
    // ...but it still has to be a word. One stray character is a slip.
    expect(validateDelivery(
      { name: 'রহিম', phone: '০১৭১২৮৪৫৬৩০', area: 'খ', district: 'গাজীপুর', zone: 'outside_dhaka', address: 'বাসা ১' }, t,
    )).toEqual({ area: 'error.areaRequired' });
    // A district we do not ship to cannot price anything, free text or not.
    expect(validateDelivery(
      { name: 'রহিম', phone: '০১৭১২৮৪৫৬৩০', area: 'মার্স', district: 'মঙ্গল', zone: 'outside_dhaka', address: 'বাসা ১' }, t,
    )).toEqual({ district: 'error.districtRequired' });
    // A real thana, but not one in the district above it: stale state, and the
    // delivery would be priced for somewhere the customer did not choose.
    expect(validateDelivery(
      { name: 'রহিম', phone: '০১৭১২৮৪৫৬৩০', area: 'dhanmondi-dhaka', district: 'খুলনা', zone: 'inside_dhaka', address: 'বাসা ১' }, t,
    )).toEqual({ area: 'error.areaRequired' });
    // Bangla digits still pass; note 01712345678 would now be flagged as a
    // sequential pattern, so this fixture uses an ordinary number.
    expect(validateDelivery(
      { name: 'রহিম', phone: '০১৭১২৮৪৫৬৩০', area: 'dhanmondi-dhaka', district: 'ঢাকা', zone: 'inside_dhaka', address: 'বাসা ১, রোড ২' }, t,
    )).toEqual({});
  });

  it('labels totals as excluding delivery until the charge is known', () => {
    expect(payableAmount({ subtotal: 1000, delivery: null, zone: '', deliveryKnown: true })).toEqual({ includesDelivery: false, amount: 1000 });
    expect(payableAmount({ subtotal: 1000, delivery: 70, zone: 'inside_dhaka', deliveryKnown: true })).toEqual({ includesDelivery: true, amount: 1070 });
    expect(payableAmount({ subtotal: 1000, discount: 100, delivery: null, zone: 'inside_dhaka', deliveryKnown: false })).toEqual({ includesDelivery: false, amount: 900 });
  });

  it('keeps customer-facing server errors and replaces technical ones', () => {
    const t = (k: string) => k;
    expect(friendlyOrderError('We could not place your order. Please try again.', t)).toBe('We could not place your order. Please try again.');
    expect(friendlyOrderError('Missing required field: phone', t)).toBe('error.orderFailed');
    // Transport failures are a connection problem, not an order rejection (FIX-02 §3.9).
    expect(friendlyOrderError('Failed to fetch', t)).toBe('error.network');
    expect(friendlyOrderError("Unexpected token '<', \"<!DOCTYPE\" is not valid JSON", t)).toBe('error.network');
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
    expect(availablePaymentMethods({ cod: { enabled: true }, bkash: { enabled: true }, nagad: { enabled: false } })).toEqual(['cod', 'bkash', 'rocket', 'upay']);
    expect(availablePaymentMethods({})).toEqual(['cod', 'bkash', 'nagad', 'rocket', 'upay']);
  });

  it('hides a wallet with no receiving number, so no one is shown a blank number', () => {
    const charges = { bkashChargePercent: 1.49, nagadChargeFlat: 11.49, rocketChargePercent: 1.8, upayChargePercent: 0 };
    const payment = { paymentNumber: '', bkashNumber: '01711111111', nagadNumber: '', rocketNumber: '', upayNumber: '', ...charges };
    expect(availablePaymentMethods({}, payment)).toEqual(['cod', 'bkash']);
    // COD never depends on a number.
    expect(availablePaymentMethods({}, { ...payment, bkashNumber: '' })).toEqual(['cod']);
    // bKash merchant mode is settled by the gateway, so it needs no number of its own.
    expect(
      availablePaymentMethods({ bkash: { enabled: true, payment_type: 'merchant' } }, { ...payment, bkashNumber: '' }),
    ).toEqual(['cod', 'bkash']);
  });

  it('adds each wallet transfer charge and rounds up so the shop is never short', () => {
    const p = { paymentNumber: '', bkashNumber: '01', nagadNumber: '01', rocketNumber: '01', upayNumber: '01',
      bkashChargePercent: 1.49, nagadChargeFlat: 11.49, rocketChargePercent: 1.8, upayChargePercent: 0 };
    expect(walletSendAmount('bkash', 1000, p)).toBe(1015);
    expect(walletSendAmount('nagad', 1000, p)).toBe(1012);
    expect(walletSendAmount('rocket', 1000, p)).toBe(1018);
  });

  it('labels every payment method as itself, never as another wallet', () => {
    expect(paymentMethodLabel('cod', 'ক্যাশ অন ডেলিভারি')).toBe('ক্যাশ অন ডেলিভারি');
    expect(paymentMethodLabel('bkash', 'COD')).toBe('bKash');
    expect(paymentMethodLabel('nagad', 'COD')).toBe('Nagad');
    expect(paymentMethodLabel('rocket', 'COD')).toBe('Rocket');
    // An order stored under a method the shop no longer offers keeps its own name.
    expect(paymentMethodLabel('card', 'COD')).toBe('card');
  });

  // A format check, not a proof of payment: the shop still verifies the TxnID by hand.
  it('accepts a pasted transaction ID and rejects malformed ones', () => {
    expect(TXN_ID_RE.test(normalizeTxnId(' 9fd8a1bc72 '))).toBe(true);
    expect(TXN_ID_RE.test(normalizeTxnId('9FD8 A1BC 72'))).toBe(true);
    expect(TXN_ID_RE.test(normalizeTxnId('BKH12345'))).toBe(true);
    expect(TXN_ID_RE.test(normalizeTxnId('abc'))).toBe(false);
    expect(TXN_ID_RE.test(normalizeTxnId('pay-later!'))).toBe(false);
    expect(TXN_ID_RE.test(normalizeTxnId(''))).toBe(false);
  });

  it('runs a countdown only for a configured, future end date', () => {
    expect(isLiveEndDate(new Date(Date.now() + 60_000).toISOString())).toBe(true);
    expect(isLiveEndDate(new Date(Date.now() - 60_000).toISOString())).toBe(false);
    expect(isLiveEndDate('not a date')).toBe(false);
    expect(isLiveEndDate('')).toBe(false);
    expect(isFlashSaleLive({ title: 'x', endDate: new Date(Date.now() + 60_000).toISOString(), isActive: false })).toBe(false);
  });
});
