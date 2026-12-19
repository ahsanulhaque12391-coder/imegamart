import { describe, it, expect } from 'vitest';
import { createIdempotencyKeeper, newIdempotencyKey, orderSignature } from '@/lib/idempotency';

const base = { items: [{ productId: '15', quantity: 1 }], phone: '01712345678', district: 'Dhaka', area: 'Dhanmondi', payment: 'cod' };

describe('checkout idempotency key', () => {
  it('is a UUID v4', () => {
    expect(newIdempotencyKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('keeps the same key on a retry of the same order', () => {
    const keeper = createIdempotencyKeeper();
    const first = keeper.keyFor(orderSignature(base));
    const retry = keeper.keyFor(orderSignature({ ...base }));
    expect(retry).toBe(first);
  });

  it('issues a new key when the cart, phone, area, payment or coupon changes', () => {
    const keeper = createIdempotencyKeeper();
    const first = keeper.keyFor(orderSignature(base));
    expect(keeper.keyFor(orderSignature({ ...base, items: [{ productId: '15', quantity: 2 }] }))).not.toBe(first);
    const afterQty = keeper.keyFor(orderSignature({ ...base, items: [{ productId: '15', quantity: 2 }] }));
    expect(keeper.keyFor(orderSignature({ ...base, items: [{ productId: '15', quantity: 2 }], phone: '01899999999' }))).not.toBe(afterQty);
    const afterPhone = keeper.keyFor(orderSignature({ ...base, items: [{ productId: '15', quantity: 2 }], phone: '01899999999' }));
    expect(keeper.keyFor(orderSignature({ ...base, items: [{ productId: '15', quantity: 2 }], phone: '01899999999', payment: 'bkash' }))).not.toBe(afterPhone);
  });

  it('issues a new key when the charged delivery zone changes', () => {
    expect(orderSignature({ ...base, zone: 'outside_dhaka' })).not.toBe(orderSignature({ ...base, zone: 'inside_dhaka' }));
  });

  it('treats coupon codes case-insensitively and ignores a missing variant', () => {
    expect(orderSignature({ ...base, couponCode: 'save10' })).toBe(orderSignature({ ...base, couponCode: 'SAVE10 ' }));
    expect(orderSignature({ ...base, items: [{ productId: '15', quantity: 1, variant: '' }] })).toBe(orderSignature(base));
  });

  it('reset() forces a new key for the same signature', () => {
    const keeper = createIdempotencyKeeper();
    const first = keeper.keyFor(orderSignature(base));
    keeper.reset();
    expect(keeper.keyFor(orderSignature(base))).not.toBe(first);
  });
});
