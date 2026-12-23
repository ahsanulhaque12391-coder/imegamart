import { DHAKA_TOWNS, districtLabelEn, type DeliveryZone } from './districts';

/**
 * What the customer typed at the checkout. The fields are those of a Shopify checkout
 * (Contact → Delivery → Shipping method → Payment → Billing address), at the owner's
 * request; what orders.php needs is derived from them when the order is sent.
 */
export interface CheckoutDraft {
  /** An email address or a mobile number. */
  contact: string;
  firstName: string;
  lastName: string;
  address: string;
  /** As typed. lib/deliveryPlace.ts finds out which delivery rate that is. */
  city: string;
  postalCode: string;
  phone: string;
  /** The shipping method the customer tapped; '' = the city decides. */
  picked: DeliveryZone | '';
  emailOffers: boolean;
  smsOffers: boolean;
  saveInfo: boolean;
  billingSame: boolean;
  billingFirstName: string;
  billingLastName: string;
  billingAddress: string;
  billingCity: string;
  billingPostalCode: string;
  billingPhone: string;
}

export const emptyDraft: CheckoutDraft = {
  contact: '', firstName: '', lastName: '', address: '', city: '', postalCode: '', phone: '', picked: '',
  emailOffers: false, smsOffers: false, saveInfo: false,
  billingSame: true, billingFirstName: '', billingLastName: '', billingAddress: '', billingCity: '', billingPostalCode: '', billingPhone: '',
};

/** This tab: closing and reopening a checkout never loses what was typed. Cleared after a successful order. */
const KEY = 'imegamart_checkout_draft';
/** This browser: only for a customer who ticked "Save this information for next time". */
const SAVED_KEY = 'imegamart_checkout_saved';

export const fullName = (form: Pick<CheckoutDraft, 'firstName' | 'lastName'>) => `${form.firstName} ${form.lastName}`.trim();

/** The email address in the contact field, or '' when it holds something else. */
export const contactEmail = (contact: string) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.trim()) ? contact.trim() : '');

function read(raw: string | null): CheckoutDraft | null {
  if (!raw) return null;
  const p = JSON.parse(raw) as Record<string, unknown>;
  const text = (key: string) => (typeof p[key] === 'string' ? p[key] as string : '');
  // Until 23 Dec 2026 the form had a phone and an email field, an apartment line and a list of cities.
  const listed = (value: string) => DHAKA_TOWNS.find((town) => town.id === value)?.en ?? districtLabelEn(value);
  const draft: CheckoutDraft = {
    ...emptyDraft,
    ...Object.fromEntries(Object.entries(emptyDraft).filter(([key, empty]) => typeof p[key] === typeof empty).map(([key]) => [key, p[key]])),
    contact: text('contact') || text('email') || text('phone'),
    address: [text('address'), text('apartment')].filter(Boolean).join(', '),
    city: 'city' in p ? text('city') : text('zone') === 'sub_dhaka' && text('area') === 'ঢাকা' ? '' : listed(text('area')),
    billingCity: listed(text('billingCity')),
    emailOffers: p.emailOffers === true || p.marketing === true,
  };
  return draft;
}

export function loadCheckoutDraft(): CheckoutDraft {
  try {
    return read(sessionStorage.getItem(KEY)) ?? read(localStorage.getItem(SAVED_KEY)) ?? { ...emptyDraft };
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

/** Called with the order: keeps the details in this browser, or forgets the ones kept before when the box is not ticked. */
export function rememberDetails(draft: CheckoutDraft): void {
  try {
    if (draft.saveInfo) localStorage.setItem(SAVED_KEY, JSON.stringify(draft));
    else localStorage.removeItem(SAVED_KEY);
  } catch { /* storage unavailable */ }
}

// Phone rules live in one place (src/lib/phone.ts), mirroring the authoritative
// PHP copy. Re-exported here so existing imports keep working.
export { normalizeBdPhone, BD_MOBILE_RE } from './phone';
