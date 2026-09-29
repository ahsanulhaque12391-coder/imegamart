/**
 * The single line a "Buy Now" checkout is for.
 *
 * Buy Now is a route (/checkout?mode=buynow) rather than a modal, so the item
 * has to outlive the click that started it — a reload, a back/forward, or a
 * bKash round trip must all land on the same order. Only the identity is
 * stored: the price, name and stock are re-read from the catalogue on arrival,
 * so a stale tab can never check out at yesterday's price.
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

export function setBuyNowItem(item: BuyNowItem): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(item));
  } catch { /* storage unavailable — checkout falls back to the empty state */ }
}

export function loadBuyNowItem(): BuyNowItem | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BuyNowItem>;
    const productId = String(parsed.productId ?? '');
    if (!productId) return null;
    const quantity = Math.max(1, Math.floor(Number(parsed.quantity) || 1));
    return {
      productId,
      quantity,
      ...(parsed.size ? { size: String(parsed.size) } : {}),
      ...(parsed.color ? { color: String(parsed.color) } : {}),
    };
  } catch {
    return null;
  }
}

export function clearBuyNowItem(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}
