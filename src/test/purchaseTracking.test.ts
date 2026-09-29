import { describe, it, expect, beforeEach, vi } from 'vitest';
import { trackPurchase } from '@/lib/pixelEvents';

/**
 * Revenue reporting, not cosmetics.
 *
 * Two defects this guards, both found in audit:
 *  1. purchase pushed the shipping-INCLUSIVE total to the dataLayer while the
 *     gtag path sent the item subtotal, so GA4 reported two different revenues
 *     for one order depending on whether GTM or gtag delivered the event.
 *  2. add_to_cart carried item_variant but purchase did not, so a shop could
 *     see which option was added to the cart and never which one sold.
 *
 * With no pixel ids configured (the default), trackPurchase only reaches the
 * dataLayer, which is exactly the path under test.
 */

interface DlEntry { event?: string; ecommerce?: Record<string, unknown> | null }

function dataLayer(): DlEntry[] {
  return (window as unknown as { dataLayer?: DlEntry[] }).dataLayer ?? [];
}

function lastPurchase(): { value: number; currency: string; transaction_id: string; shipping: number; items: Record<string, unknown>[] } {
  const hit = [...dataLayer()].reverse().find((e) => e.event === 'purchase');
  if (!hit || !hit.ecommerce) throw new Error('no purchase event on the dataLayer');
  return hit.ecommerce as never;
}

const ITEMS = [
  { id: '101', quantity: 2, name: 'ইয়ারবাডস', price: 500, category: 'ইলেকট্রনিক্স', variant: 'M / কালো' },
  { id: '102', quantity: 1, name: 'ডেস্ক ল্যাম্প', price: 150, category: 'হোম' },
];

describe('purchase tracking', () => {
  beforeEach(() => {
    localStorage.clear();                       // no pixel ids => dataLayer only
    (window as unknown as { dataLayer: DlEntry[] }).dataLayer = [];
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  it('reports the item subtotal, not the shipping-inclusive total', () => {
    // 2×500 + 1×150 = 1150 items, + 70 delivery = 1220 charged.
    trackPurchase('IM-1001', 1220, ITEMS, 70);

    const ecom = lastPurchase();
    expect(ecom.value).toBe(1150);
    // Shipping is its own field; adding it to value as well double-counts it.
    expect(ecom.shipping).toBe(70);
    expect(ecom.value).not.toBe(1220);
  });

  it('prefers the server-calculated items value when given one', () => {
    // The server is authoritative on price; a coupon makes the client's
    // total-minus-shipping arithmetic wrong.
    trackPurchase('IM-1002', 1020, ITEMS, 70, 'SAVE100', undefined, undefined, 1050);
    expect(lastPurchase().value).toBe(1050);
  });

  it('carries the identifiers GA4 and Google Ads need', () => {
    trackPurchase('IM-1003', 1220, ITEMS, 70, 'SAVE100');
    const ecom = lastPurchase();
    expect(ecom.transaction_id).toBe('IM-1003');
    expect(ecom.currency).toBe('BDT');
    expect(ecom).toMatchObject({ coupon: 'SAVE100' });
  });

  it('reports which variant actually sold', () => {
    trackPurchase('IM-1004', 1220, ITEMS, 70);
    const items = lastPurchase().items;
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ item_id: '101', item_variant: 'M / কালো', quantity: 2, price: 500 });
    // A product with no options must not gain an empty variant key.
    expect(items[1]).not.toHaveProperty('item_variant');
  });

  it('clears the previous ecommerce object before pushing', () => {
    trackPurchase('IM-1005', 1220, ITEMS, 70);
    const entries = dataLayer();
    const purchaseAt = entries.findIndex((e) => e.event === 'purchase');
    // GTM best practice: a stale ecommerce object must not bleed into the next event.
    expect(entries[purchaseAt - 1]).toEqual({ ecommerce: null });
  });

  it('never reports a negative value when shipping exceeds the total', () => {
    trackPurchase('IM-1006', 50, ITEMS, 200);
    expect(lastPurchase().value).toBeGreaterThanOrEqual(0);
  });
});
