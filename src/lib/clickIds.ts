/**
 * Ad click identifiers (Meta `fbclid`, TikTok `ttclid`).
 *
 * A shopper lands from an ad with the id in the URL, then browses, then checks
 * out — often minutes later, on a different page, after a reload. The id is
 * only ever present on that first URL, so it has to be captured the moment it
 * appears and kept until the order is placed. Without it the server-side
 * Purchase event cannot be attributed to the ad that paid for it.
 *
 * Stored in localStorage, not a cookie: nothing here is sent automatically with
 * every request, and it never leaves the browser except on the order payload.
 *
 * Expiry matches the platforms' attribution windows (Meta 7 days for `fbc`,
 * TikTok likewise): a click from last month did not cause today's order, and
 * claiming it did would corrupt the store's own reporting.
 */

const KEY = 'imegamart_click_ids';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface ClickIds {
  fbclid?: string;
  ttclid?: string;
  /** Meta's required form: fb.1.<click timestamp ms>.<fbclid>. */
  fbc?: string;
  /** Meta's browser pixel cookie, read at send time rather than stored. */
  fbp?: string;
}

interface StoredClickIds {
  fbclid?: string;
  ttclid?: string;
  fbc?: string;
  /** When the click was first seen, for expiry. */
  ts: number;
}

/** Click ids are opaque tokens; anything else is not one of ours. */
const SANE = /^[A-Za-z0-9_.-]{1,255}$/;

function read(): StoredClickIds | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredClickIds>;
    const ts = Number(parsed.ts) || 0;
    if (!ts || Date.now() - ts > MAX_AGE_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    return {
      ts,
      ...(parsed.fbclid && SANE.test(parsed.fbclid) ? { fbclid: parsed.fbclid } : {}),
      ...(parsed.ttclid && SANE.test(parsed.ttclid) ? { ttclid: parsed.ttclid } : {}),
      ...(parsed.fbc ? { fbc: String(parsed.fbc) } : {}),
    };
  } catch {
    return null;
  }
}

/** The `_fbp` cookie the Meta pixel sets, if the pixel is present at all. */
function readFbp(): string | undefined {
  try {
    const match = document.cookie.match(/(?:^|;\s*)_fbp=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Capture any click id in the current URL. Call once per page load, as early as
 * possible — a later navigation drops the query string.
 *
 * A NEW click always wins over a stored one: the shopper clicked a second ad,
 * and that is the one that brought them back.
 */
export function captureClickIds(search: string = window.location.search): void {
  try {
    const params = new URLSearchParams(search);
    const fbclid = params.get('fbclid') ?? undefined;
    const ttclid = params.get('ttclid') ?? undefined;
    if (!fbclid && !ttclid) return;

    const existing = read();
    const now = Date.now();
    const next: StoredClickIds = { ...existing, ts: now };

    if (fbclid && SANE.test(fbclid)) {
      next.fbclid = fbclid;
      // Stamped now because now IS the click — this only runs on the landing.
      next.fbc = `fb.1.${now}.${fbclid}`;
    }
    if (ttclid && SANE.test(ttclid)) next.ttclid = ttclid;

    localStorage.setItem(KEY, JSON.stringify(next));
  } catch { /* storage unavailable — attribution degrades, nothing breaks */ }
}

/** What to attach to an order payload. Empty object when there is nothing. */
export function getClickIds(): ClickIds {
  const stored = read();
  const fbp = readFbp();
  return {
    ...(stored?.fbclid ? { fbclid: stored.fbclid } : {}),
    ...(stored?.ttclid ? { ttclid: stored.ttclid } : {}),
    ...(stored?.fbc ? { fbc: stored.fbc } : {}),
    ...(fbp ? { fbp } : {}),
  };
}

export function clearClickIds(): void {
  try { localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}
