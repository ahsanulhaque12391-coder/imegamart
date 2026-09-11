/**
 * Delivery details typed into Buy Now / Checkout, kept for this browser tab only
 * (sessionStorage) so closing and reopening a checkout never loses them.
 * Cleared after a successful order.
 */
export interface CheckoutDraft {
  name: string;
  phone: string;
  district: string;
  address: string;
}

const KEY = 'imegamart_checkout_draft';
export const emptyDraft: CheckoutDraft = { name: '', phone: '', district: '', address: '' };

export function loadCheckoutDraft(): CheckoutDraft {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return { ...emptyDraft };
    const parsed = JSON.parse(raw) as Partial<CheckoutDraft>;
    return {
      name: String(parsed.name ?? ''),
      phone: String(parsed.phone ?? ''),
      district: String(parsed.district ?? ''),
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

/** Accepts 01XXXXXXXXX, +8801XXXXXXXXX, 8801…, spaces/dashes and Bangla digits; returns 01XXXXXXXXX. */
export function normalizeBdPhone(value: string): string {
  const latin = value.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
  let digits = latin.replace(/\D/g, '');
  if (digits.startsWith('880')) digits = digits.slice(2);
  return digits;
}

export const BD_MOBILE_RE = /^01[3-9]\d{8}$/;
