import { deliveryPlace, type DeliveryZone } from './districts';

/**
 * Delivery details typed into Buy Now / Checkout, kept for this browser tab only
 * (sessionStorage) so closing and reopening a checkout never loses them.
 * Cleared after a successful order (unless "save this information" is ticked).
 *
 * Field structure mirrors a Shopify checkout (Contact → Delivery → Shipping
 * method → Payment → Billing address) at the owner's request. `name`, `area`
 * and `email` are the values orders.php already understands: name = first +
 * last, area = the entry chosen in the City / District list (what prices
 * delivery server-side), email = the contact field when it holds an email address.
 */
export interface CheckoutDraft {
  name: string;
  firstName?: string;
  lastName?: string;
  /** Contact field: an email address OR a mobile number, Shopify-style. */
  contact?: string;
  phone: string;
  /** The value of the chosen City / District entry; district and zone follow from it. */
  area: string;
  /** Bengali district name. Still what orders.district stores. */
  district: string;
  /** The zone being charged. */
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
    const saved = deliveryPlace(String(p.area ?? '')) ?? deliveryPlace(String(p.district ?? ''));
    // Until 23 Dec 2026 a customer in Savar chose "Dhaka" and then a sub-area card, which never said
    // which town. Such a draft has to ask again: "Dhaka city" would quote it the cheaper city rate.
    const place = saved?.zone === 'inside_dhaka' && p.zone === 'sub_dhaka' ? undefined : saved;
    const [first, ...rest] = name.trim().split(/\s+/).filter(Boolean);
    return {
      name,
      firstName: String(p.firstName ?? first ?? ''),
      lastName: String(p.lastName ?? rest.join(' ')),
      contact: '', // legacy combined field, migrated below
      phone: String(p.phone ?? (p.contact && !String(p.contact).includes('@') ? p.contact : '')),
      area: place?.value ?? '',
      district: place?.district ?? '',
      zone: place?.zone ?? '',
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

/**
 * The address as staff and the courier read it. orders.district says only
 * "Dhaka" for Savar and the other towns around the city, so the town the
 * customer selected goes into the address, unless they already wrote it.
 */
export function deliveryAddress(form: CheckoutDraft): string {
  const typed = [form.address.trim(), form.apartment?.trim()].filter(Boolean).join(', ');
  const place = deliveryPlace(form.area);
  const has = (name: string) => typed.normalize().toLowerCase().includes(name.normalize().toLowerCase());
  const town = place?.zone === 'sub_dhaka' && !has(place.en) && !has(place.bn)
    ? (/[\u0980-\u09FF]/.test(typed) ? place.bn : place.en) // in the script they write in
    : '';
  const postal = form.postalCode?.trim();
  return [typed, town, postal ? `Postal: ${postal}` : ''].filter(Boolean).join(', ');
}

export function clearCheckoutDraft(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}

// Phone rules live in one place (src/lib/phone.ts), mirroring the authoritative
// PHP copy. Re-exported here so existing imports keep working.
export { normalizeBdPhone, BD_MOBILE_RE } from './phone';
