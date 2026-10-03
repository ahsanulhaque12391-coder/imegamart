/**
 * Event deduplication, SHA256 hashing, and first-party cookie tracking utilities.
 */

// ── SHA256 Hashing (Web Crypto API) ──

const hashCache = new Map<string, string>();

export async function sha256(input: string): Promise<string> {
  if (!input) return '';
  const key = input.trim().toLowerCase();
  const cached = hashCache.get(key);
  if (cached) return cached;

  try {
    const encoder = new TextEncoder();
    const data = encoder.encode(key);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    hashCache.set(key, hashHex);
    return hashHex;
  } catch {
    return '';
  }
}

// ── Phone normalization ──

function normalizePhoneForHash(raw: string): string {
  let digits = raw.replace(/[^0-9]/g, '');
  // Strip ALL leading 88 prefixes to prevent double-prefix
  while (digits.startsWith('88') && digits.length > 11) {
    digits = digits.substring(2);
  }
  return '88' + digits;
}

// ── Event Deduplication ──

const DEDUP_WINDOW = 5 * 60 * 1000; // 5 minutes
const firedEvents = new Map<string, number>();

/** Check if an event+id combo was already fired (prevents duplicate pixel+CAPI) */
export function isDuplicateEvent(eventName: string, eventId: string): boolean {
  const key = `${eventName}:${eventId}`;
  const prev = firedEvents.get(key);
  if (prev && Date.now() - prev < DEDUP_WINDOW) return true;

  // Cleanup old entries
  if (firedEvents.size > 200) {
    const now = Date.now();
    for (const [k, ts] of firedEvents) {
      if (now - ts > DEDUP_WINDOW) firedEvents.delete(k);
    }
  }

  firedEvents.set(key, Date.now());
  return false;
}

/** Validate event_id format — must be UUID or 8-64 char alphanumeric */
export function isValidEventId(eventId: string): boolean {
  if (typeof eventId !== 'string') return false;
  if (eventId.length < 8 || eventId.length > 64) return false;
  // Allow UUIDs, alphanumeric with dashes/underscores/dots
  return /^[a-zA-Z0-9._-]{8,64}$/.test(eventId);
}

// ── First-Party Cookie Tracking ──

/**
 * These four cookies are now written by the SERVER (api/track/identity.php),
 * not here.
 *
 * WebKit's Intelligent Tracking Prevention caps any cookie written by script
 * to seven days, so the 365- and 90-day lifetimes this file used to ask for
 * were quietly truncated on every iPhone and every Safari. A click id that is
 * supposed to last 90 days was gone in one. Set from a Set-Cookie header
 * instead, the full lifetime holds.
 *
 * So the readers below only READ. primeTrackingIdentity() asks the server to
 * mint or refresh them once per page load, handing it whatever click ids are
 * in the current URL.
 */

const FPC_NAME = '_imm_uid';

function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : undefined;
}

/** One param out of the current URL, or '' — used to pass click ids to the server. */
function urlParam(name: string): string {
  try {
    return new URL(window.location.href).searchParams.get(name) || '';
  } catch {
    return '';
  }
}

let identityPrimed: Promise<void> | null = null;

/**
 * Ask the server to set the identity cookies for this visit.
 *
 * Runs once per page load, whatever the cookie banner says: these are
 * first-party ids the shop uses to recognise its own returning visitor and to
 * attribute its own ad spend, and the server-side CAPI needs them even when no
 * third-party pixel is allowed to load.
 */
export function primeTrackingIdentity(apiBase = ''): Promise<void> {
  if (identityPrimed) return identityPrimed;
  const fbclid = urlParam('fbclid');
  const ttclid = urlParam('ttclid');
  identityPrimed = fetch(`${apiBase}/api/track/identity.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ ...(fbclid ? { fbclid } : {}), ...(ttclid ? { ttclid } : {}) }),
  })
    // The body is drained even though nothing needs it: the cookies arrive in
    // the response HEADERS, but a fetch whose body is never read leaves the
    // stream open, and the browser keeps counting the connection as in
    // flight. That alone is enough to stop a page ever reaching network idle.
    .then((res) => res.text())
    .then(() => undefined)
    .catch(() => undefined); // offline or blocked: the readers just return nothing
  return identityPrimed;
}

/** Our own visitor id. Server-set; '' until primeTrackingIdentity() has run. */
export function getFirstPartyCookie(): string {
  return readCookie(FPC_NAME) || '';
}

/** Meta click id (_fbc). Server-set from ?fbclid= on the landing page. */
export function getFbc(): string | undefined {
  return readCookie('_fbc');
}

/** Meta browser id (_fbp). Server-set when fbevents.js has not made one. */
export function getFbp(): string | undefined {
  return readCookie('_fbp');
}

/** TikTok click id. Server-set from ?ttclid= on the landing page. */
export function getTtclid(): string | undefined {
  return readCookie('_ttclid');
}
