/**
 * The lines a "Buy Now" checkout is for.
 *
 * Buy Now is a route (/checkout?mode=buynow) rather than a modal, so the items
 * have to outlive the click that started it — a reload, a back/forward, or a
 * bKash round trip must all land on the same order. Only the identity is
 * stored: the price, name and stock are re-read from the catalogue on arrival,
 * so a stale tab can never check out at yesterday's price.
 *
 * The cart stays untouched by Buy Now, which is the whole point of it.
 *
 * sessionStorage, not localStorage: it is scoped to this tab and this visit.
 */

const KEY = 'imegamart_buy_now_item';

export interface BuyNowItem {
  productId: string;
  quantity: number;
  size?: string;
  color?: string;
}

function parseItem(raw: unknown): BuyNowItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<BuyNowItem>;
  const productId = String(parsed.productId ?? '');
  if (!productId) return null;
  return {
    productId,
    quantity: Math.max(1, Math.floor(Number(parsed.quantity) || 1)),
    ...(parsed.size ? { size: String(parsed.size) } : {}),
    ...(parsed.color ? { color: String(parsed.color) } : {}),
  };
}

/** Start a Buy Now with one line, replacing anything a previous one left. */
export function setBuyNowItem(item: BuyNowItem): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify([item]));
  } catch { /* storage unavailable — checkout falls back to the empty state */ }
}

/** One line; a checkout that was open before 23 Dec 2026 may still hold more. */
export function loadBuyNowItems(): BuyNowItem[] {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    return (Array.isArray(parsed) ? parsed : [parsed]).map(parseItem).filter((i): i is BuyNowItem => i !== null);
  } catch {
    return [];
  }
}

export function clearBuyNowItem(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}
