import { describe, it, expect, beforeEach, vi } from 'vitest';
import { trackOrderPlaced, trackPurchase } from '@/lib/pixelEvents';

/**
 * The server decides whether a placed order is a purchase. An accepted COD
 * order is one, and the browser reports it under the server's event id; an
 * order still waiting for its online payment leaves only a note.
 */

interface DlEntry {
  event?: string; event_id?: string; order_id?: string;
  ecommerce?: { transaction_id?: string; value?: number; shipping?: number; items?: { item_id: string; quantity: number }[] };
}

function dataLayer(): DlEntry[] {
  return (window as unknown as { dataLayer?: DlEntry[] }).dataLayer ?? [];
}

describe('order placed', () => {
  beforeEach(() => {
    localStorage.clear();
    (window as unknown as { dataLayer: DlEntry[] }).dataLayer = [];
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  it('reports an accepted order as one purchase under the server event id', () => {
    trackPurchase('IM-1003', 'srv-event-1', 1120, 1000, 120, [{ id: '101', quantity: 2, price: 500 }]);
    const purchases = dataLayer().filter((e) => e.event === 'purchase');
    expect(purchases).toHaveLength(1);
    expect(purchases[0].event_id).toBe('srv-event-1');
    expect(purchases[0].ecommerce).toMatchObject({
      transaction_id: 'IM-1003', value: 1120, shipping: 120, // value = order total incl. delivery items: [{ item_id: '101', quantity: 2 }],
    });
  });

  it('sends no purchase for an order that is only placed', () => {
    const fbq = vi.fn();
    (window as unknown as { fbq: typeof fbq }).fbq = fbq;
    trackOrderPlaced('IM-1001', 1220, [{ id: '101', quantity: 2, price: 500 }]);
    expect(dataLayer().some((e) => e.event === 'purchase')).toBe(false);
    expect(fbq).not.toHaveBeenCalled();
  });

  it('leaves a non-conversion note GTM does not listen for', () => {
    trackOrderPlaced('IM-1002', 1220, [{ id: '101', quantity: 2 }]);
    expect(dataLayer().find((e) => e.event === 'order_placed')?.order_id).toBe('IM-1002');
  });
});
