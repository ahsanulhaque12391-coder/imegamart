/**
 * The lines a "Buy Now" checkout is for.
 *
 * Buy Now is a route (/checkout?mode=buynow) rather than a modal, so the items
 * have to outlive the click that started it — a reload, a back/forward, or a
 * bKash round trip must all land on the same order. Only the identity is
 * stored: the price, name and stock are re-read from the catalogue on arrival,
 * so a stale tab can never check out at yesterday's price.
 *
 * It is a LIST, not one line, because checkout offers an upsell. Before that
 * it was a single object, and the upsell button added to the cart instead —
 * a basket this order never reads, so the item silently never got bought.
 * The cart still stays untouched by Buy Now, which is the whole point of it.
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

function sameLine(a: BuyNowItem, b: BuyNowItem): boolean {
  return a.productId === b.productId && a.size === b.size && a.color === b.color;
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

export function setBuyNowItems(items: BuyNowItem[]): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(items));
  } catch { /* storage unavailable — checkout falls back to the empty state */ }
}

/** Start a Buy Now with one line, replacing anything a previous one left. */
export function setBuyNowItem(item: BuyNowItem): void {
  setBuyNowItems([item]);
}

export function loadBuyNowItems(): BuyNowItem[] {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    // A single object is the pre-upsell shape: a checkout already in flight
    // when this shipped still loads instead of emptying itself.
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list.map(parseItem).filter((i): i is BuyNowItem => i !== null);
  } catch {
    return [];
  }
}

/** The first line, for callers that only ever deal in one. */
export function loadBuyNowItem(): BuyNowItem | null {
  return loadBuyNowItems()[0] ?? null;
}

/** Add a line, or raise the quantity when that exact option is already there. */
export function addBuyNowItem(item: BuyNowItem): void {
  const items = loadBuyNowItems();
  const existing = items.find((i) => sameLine(i, item));
  if (existing) existing.quantity += item.quantity;
  else items.push(item);
  setBuyNowItems(items);
}

export function clearBuyNowItem(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}
