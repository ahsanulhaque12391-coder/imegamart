import { zoneInDistrict, type DeliveryZone } from './districts';

/**
 * Delivery details typed into Buy Now / Checkout, kept for this browser tab only
 * (sessionStorage) so closing and reopening a checkout never loses them.
 * Cleared after a successful order (unless "save this information" is ticked).
 *
 * Field structure mirrors a Shopify checkout (Contact → Delivery → Shipping
 * method → Payment → Billing address) at the owner's request. `name`, `area`
 * and `email` are the derived values orders.php already understands:
 * name = first + last, area = the chosen city/district (what prices delivery
 * server-side), email = the contact field when it holds an email address.
 */
export interface CheckoutDraft {
  name: string;
  firstName?: string;
  lastName?: string;
  /** Contact field: an email address OR a mobile number, Shopify-style. */
  contact?: string;
  phone: string;
  /** City/district name — what decides the delivery zone. */
  area: string;
  /** Bengali district name. Still what orders.district stores. */
  district: string;
  /**
   * The zone actually being charged. Auto-filled from the district, but the
   * customer can pick the dearer zone on the shipping-method cards.
   */
  zone: DeliveryZone | '';
  address: string;
  apartment?: string;
  postalCode?: string;
  email?: string;
  marketing?: boolean;
  saveInfo?: boolean;
  billingSame?: boolean;
  billingAddress?: string;
  billingApartment?: string;
  billingCity?: string;
  billingPostalCode?: string;
  billingPhone?: string;
}

const KEY = 'imegamart_checkout_draft';
export const emptyDraft: CheckoutDraft = {
  name: '', firstName: '', lastName: '', contact: '', phone: '', area: '', district: '',
  zone: '', address: '', apartment: '', postalCode: '', email: '',
  marketing: false, saveInfo: false, billingSame: true,
  billingAddress: '', billingApartment: '', billingCity: '', billingPostalCode: '', billingPhone: '',
};

export function loadCheckoutDraft(): CheckoutDraft {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return { ...emptyDraft };
    const p = JSON.parse(raw) as Partial<CheckoutDraft>;
    const name = String(p.name ?? '');
    const [first, ...rest] = name.trim().split(/\s+/).filter(Boolean);
    return {
      name,
      firstName: String(p.firstName ?? first ?? ''),
      lastName: String(p.lastName ?? rest.join(' ')),
      contact: '', // legacy combined field, migrated below
      phone: String(p.phone ?? (p.contact && !String(p.contact).includes('@') ? p.contact : '')),
      // The checkout asks for the district only; a thana saved by an older version would be priced differently from what it shows.
      area: String(p.district ?? ''),
      district: String(p.district ?? ''),
      zone: zoneInDistrict(String(p.district ?? ''), String(p.zone ?? '')),
      address: String(p.address ?? ''),
      apartment: String(p.apartment ?? ''),
      postalCode: String(p.postalCode ?? ''),
      email: String(p.email ?? (p.contact && String(p.contact).includes('@') ? p.contact : '')),
      marketing: p.marketing === true,
      saveInfo: p.saveInfo === true,
      billingSame: p.billingSame !== false,
      billingAddress: String(p.billingAddress ?? ''),
      billingApartment: String(p.billingApartment ?? ''),
      billingCity: String(p.billingCity ?? ''),
      billingPostalCode: String(p.billingPostalCode ?? ''),
      billingPhone: String(p.billingPhone ?? ''),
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
