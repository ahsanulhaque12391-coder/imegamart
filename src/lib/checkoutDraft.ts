import type { DeliveryZone } from './areas';

/**
 * Delivery details typed into Buy Now / Checkout, kept for this browser tab only
 * (sessionStorage) so closing and reopening a checkout never loses them.
 * Cleared after a successful order.
 */
export interface CheckoutDraft {
  name: string;
  phone: string;
  /** Thana id from src/lib/areas.ts — what decides the delivery zone. */
  area: string;
  /** Bengali district name, derived from the area. Still what orders.district stores. */
  district: string;
  /**
   * The zone actually being charged. Auto-filled from the area, but the
   * customer can override it on the zone cards, so it is stored separately.
   */
  zone: DeliveryZone | '';
  address: string;
  email?: string;
  landmark?: string;
}

const KEY = 'imegamart_checkout_draft';
export const emptyDraft: CheckoutDraft = { name: '', phone: '', area: '', district: '', zone: '', address: '', email: '', landmark: '' };

export function loadCheckoutDraft(): CheckoutDraft {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return { ...emptyDraft };
    const parsed = JSON.parse(raw) as Partial<CheckoutDraft>;
    return {
      name: String(parsed.name ?? ''),
      phone: String(parsed.phone ?? ''),
      area: String(parsed.area ?? ''),
      district: String(parsed.district ?? ''),
      zone: parsed.zone === 'inside_dhaka' || parsed.zone === 'outside_dhaka' ? parsed.zone : '',
      address: String(parsed.address ?? ''),
    };
  } catch {
    return { ...emptyDraft };
  }
}

export function saveCheckoutDraft(draft: CheckoutDraft): void {
  try { sessionStorage.setItem(KEY, JSON.stringify(draft)); } catch { /* storage unavailable */ }
}

export function clearCheckoutDraft(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}

// Phone rules live in one place (src/lib/phone.ts), mirroring the authoritative
// PHP copy. Re-exported here so existing imports keep working.
export { normalizeBdPhone, BD_MOBILE_RE } from './phone';
