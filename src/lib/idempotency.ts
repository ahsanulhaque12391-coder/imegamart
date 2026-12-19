/**
 * Order idempotency key for checkout.
 *
 * orders.php stores (key, phone, payload hash) and replays the original
 * response for the same key + same payload, so a retry after a timeout or a
 * 504 cannot create a second order. The key must therefore stay the SAME
 * while the customer retries, and change only when what they are ordering
 * changes (items, phone, district/area/zone, payment method, coupon).
 */

/** UUID v4, with fallbacks for browsers without crypto.randomUUID (old Safari / WebViews). */
export function newIdempotencyKey(): string {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c?.randomUUID) return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface OrderSignatureInput {
  items: Array<{ productId: string; quantity: number; variant?: string }>;
  phone: string;
  district: string;
  area: string;
  /** The zone being charged: it changes the delivery, so it changes the order. */
  zone?: string;
  payment: string;
  couponCode?: string;
}

/** What makes two submissions "the same order". Mirrors the payload hash in orders.php. */
export function orderSignature(input: OrderSignatureInput): string {
  return JSON.stringify({
    items: input.items.map((i) => [i.productId, i.quantity, i.variant ?? '']),
    phone: input.phone,
    district: input.district,
    area: input.area,
    zone: input.zone ?? '',
    payment: input.payment,
    coupon: (input.couponCode ?? '').trim().toUpperCase(),
  });
}

/**
 * Keeps one key per order signature. `keyFor(sig)` returns the same key as
 * long as the signature is unchanged and a fresh one once it changes.
 */
export function createIdempotencyKeeper(generate: () => string = newIdempotencyKey) {
  let signature = '';
  let key = '';
  return {
    keyFor(sig: string): string {
      if (sig !== signature || !key) {
        signature = sig;
        key = generate();
      }
      return key;
    },
    /** Force a new key for the same signature (e.g. after a confirmed success, so a later identical order is not replayed). */
    reset() { signature = ''; key = ''; },
  };
}
