import { fetchWithTimeout } from '@/lib/apiFetch';
/**
 * PayPulse — browser side.
 *
 * This file deliberately holds no keys and no signing logic. The browser's only
 * jobs are to remember what the customer ordered across the redirect, and to
 * ASK the server what happened when they come back. Payment state is decided
 * entirely in PHP: landing on the return URL proves nothing, and nothing here
 * can mark an order paid.
 *
 * Mirrors the existing bKash pattern (bkashService.ts) rather than inventing a
 * second one, so there is one way this shop survives a payment redirect.
 */

/** What the confirmation page needs to render an order it did not navigate to. */
export interface PayPulsePendingOrder {
  orderId: string;
  customerName: string;
  customerPhone: string;
  district: string;
  /** The zone delivery was charged at: which delivery time the thank-you page names. */
  zone?: string;
  address: string;
  items: { productId?: string; productName: string; quantity: number; price: number; variant?: string; image?: string }[];
  subtotal: number;
  delivery: number;
  discount: number;
  total: number;
  payment: string;
  couponCode?: string;
  /** Buy Now bought one item outside the cart; the cart must survive untouched. */
  buyNow?: boolean;
  /** The backend's event identity, so the browser Purchase copy deduplicates. */
  eventId?: string;
  /** GA4 item subtotal as the server computed it. */
  itemsValue?: number;
}

/**
 * One word for the page to render. `manual` means this order was never a
 * PayPulse order — the existing manual MFS flow owns it.
 */
export type PaymentState = 'paid' | 'pending' | 'failed' | 'expired' | 'cancelled' | 'manual';

export interface PaymentStatus {
  orderId: string;
  orderStatus: string;
  paymentStatus: string;
  verificationMethod: 'manual' | 'paypulse';
  paymentMethod: string;
  total: number;
  state: PaymentState;
}

const PENDING_KEY = 'paypulse_pending_order';
const TRACKED_KEY = 'paypulse_purchase_tracked';

/**
 * Hold the order across the redirect.
 *
 * sessionStorage, not the URL: the phone number and address never travel
 * through PayPulse's query string, referrer headers or browser history.
 */
export function storePayPulsePending(order: PayPulsePendingOrder): void {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(order));
  } catch { /* private mode: the page falls back to the status endpoint alone */ }
}

export function getPayPulsePending(): PayPulsePendingOrder | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    return raw ? (JSON.parse(raw) as PayPulsePendingOrder) : null;
  } catch {
    return null;
  }
}

export function clearPayPulsePending(): void {
  try {
    sessionStorage.removeItem(PENDING_KEY);
  } catch { /* nothing to clear */ }
}

/**
 * Claim the right to report this order's Purchase event, once.
 *
 * The customer can refresh the confirmation page, or reopen it from history,
 * and a payment page can be returned to twice. Without this, every reload would
 * send another Purchase to GA4/Meta/TikTok and inflate revenue. Returns true
 * only to the first caller for a given order.
 *
 * localStorage, not sessionStorage: a reload in a new tab is still the same
 * purchase.
 */
export function claimPurchaseTracking(orderId: string): boolean {
  if (!orderId) return false;
  try {
    const raw = localStorage.getItem(TRACKED_KEY);
    const seen: string[] = raw ? (JSON.parse(raw) as string[]) : [];
    if (seen.includes(orderId)) return false;
    // Bounded: this is a duplicate guard, not a purchase history.
    localStorage.setItem(TRACKED_KEY, JSON.stringify([...seen, orderId].slice(-40)));
    return true;
  } catch {
    // Storage unavailable. Reporting once is better than never, and the server
    // copy shares the same event id, so the platforms still deduplicate.
    return true;
  }
}

/**
 * Ask the server what actually happened to this order's payment.
 *
 * Needs the phone the order was placed with, exactly as order tracking does —
 * an order id on its own reveals nothing, so a guessed ?order= returns 404.
 */
export async function fetchPaymentStatus(orderId: string, phone: string): Promise<PaymentStatus | null> {
  const cleanOrder = orderId.replace(/[^A-Za-z0-9_-]/g, '');
  const cleanPhone = phone.replace(/[^0-9]/g, '');
  if (!cleanOrder || !cleanPhone) return null;

  try {
    const params = new URLSearchParams({ order: cleanOrder, phone: cleanPhone });
    const res = await fetchWithTimeout(`/api/paypulse/status.php?${params}`, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const data = (await res.json()) as PaymentStatus & { success?: boolean };
    return data?.success ? data : null;
  } catch {
    // Offline or blocked. The caller keeps showing "verifying" rather than
    // telling someone who has paid that they have not.
    return null;
  }
}

/**
 * How long to keep asking, and how long to wait between asks.
 *
 * The schedule is set by PayPulse's own limit: automatic verification is capped
 * at 120 seconds, after which an unconfirmed payment is handed to the merchant's
 * manual review queue. Giving up earlier than that would show "we are still
 * confirming" to customers whose payment was about to be confirmed — so the poll
 * covers the whole window, then stops.
 *
 * Still strictly bounded: twelve requests over two minutes, backing off as it
 * goes, because nearly every confirmation lands in the first few seconds and an
 * unbounded poll would hammer the endpoint from every abandoned tab.
 */
export const POLL_DELAYS_MS = [
  1500, 2500, 4000, 6000, 8000, 10000, 12000, 15000, 20000, 20000, 20000,
] as const;
