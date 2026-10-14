import { describe, it, expect, beforeEach } from 'vitest';
import { withEventId, dlAddToCart, dlViewCart } from '@/lib/dataLayer';

describe('dataLayer event_id for GTM pixel deduplication', () => {
  beforeEach(() => {
    window.dataLayer = [];
  });

  it('carries the CAPI event id on the push made inside withEventId', () => {
    withEventId('evt-123', () => dlAddToCart([{ item_id: '9', item_name: 'x', price: 799, quantity: 1 }], 799));
    const push = (window.dataLayer as Record<string, unknown>[]).find(e => e.event === 'add_to_cart');
    expect(push?.event_id).toBe('evt-123');
  });

  it('does not leak the id onto a later push', () => {
    withEventId('evt-123', () => dlAddToCart([], 0));
    dlViewCart([], 0);
    const push = (window.dataLayer as Record<string, unknown>[]).find(e => e.event === 'view_cart');
    expect(push && 'event_id' in push).toBe(false);
  });
});
