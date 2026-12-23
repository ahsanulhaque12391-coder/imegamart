/**
 * Server-side tracking bridge with retry queue & event quality logging.
 * Sends event data ONLY to backend PHP endpoints.
 * Tokens are read server-side — NEVER sent from browser.
 */
import { trackingConfigReady } from '@/lib/trackingConfig';
import { SHOP_EMAILS, SHOP_PHONES, customerEmail, isShopPhone } from '@/lib/shopIdentity';
import { isStaffBrowser } from '@/lib/staffBrowser';
import {
  isDuplicateEvent,
  isValidEventId,
  getFirstPartyCookie,
  getFbc,
  getFbp,
  getTtclid,
  sha256,
} from '@/lib/trackingUtils';

const API_BASE = import.meta.env.VITE_API_URL || '';
const MAX_RETRIES = 2;
const RETRY_DELAY = 2000; // 2 seconds

interface ServerEventPayload {
  event_name: string;
  event_id: string;
  event_time: number;
  user_data: {
    em?: string;
    ph?: string;
    /** TikTok wants sha256("+8801…") while Meta wants sha256("8801…"); both are sent, the TikTok relay gets ph_tt as ph. */
    ph_tt?: string;
    fn?: string;
    ln?: string;
    ct?: string;
    city?: string;
    country?: string;
    client_user_agent?: string;
    fbc?: string;
    fbp?: string;
    external_id?: string;
    fpc_id?: string;
    ttclid?: string;
  };
  custom_data?: {
    value?: number;
    currency?: string;
    content_ids?: string[];
    contents?: { id: string; quantity: number; item_price?: number }[];
    order_id?: string;
    num_items?: number;
    search_string?: string;
  };
  page_url?: string;
}

/** Normalize phone: strip ALL leading +88/88 variants, then prepend 88 */
function normalizePhone(raw?: string): string | undefined {
  if (!raw) return undefined;
  let digits = raw.replace(/[^0-9]/g, '');
  // Strip leading 88 (could be double 8888 from bad input)
  while (digits.startsWith('88') && digits.length > 11) {
    digits = digits.substring(2);
  }
  return '88' + digits;
}

/** Get logged-in customer ID for cross-device matching.
 *  The customer session is now an httpOnly cookie (C1), intentionally unreadable
 *  from JS. This returns undefined so callers fall back to the first-party cookie
 *  — the effective behavior is unchanged (the prior JWT parse never matched the
 *  opaque random session token either). */
function getExternalId(): string | undefined {
  return undefined;
}

/** Get consistent external_id: logged-in user ID or first-party cookie */
function getConsistentExternalId(): string {
  const userId = getExternalId();
  if (userId) return userId;
  return getFirstPartyCookie();
}

// Hashed match keys the visitor typed at checkout, kept so every later event from
// this browser carries them too (Meta: phone/email lift reported conversions).
const MATCH_KEY = 'imm_match';
type MatchKeys = Pick<ServerEventPayload['user_data'], 'em' | 'ph' | 'ph_tt' | 'fn' | 'ln' | 'city'>;

function forgetMatch() {
  try {
    localStorage.removeItem(MATCH_KEY);
  } catch { /* storage blocked */ }
}

/** The details a customer typed in this browser. A record without a phone, or with the shop's own,
 *  was left by a test order and is forgotten whole: its name, city and email went out with every
 *  visit from that browser (Meta: "duplicate client Emails", 98% of PageView, 2026-12-22). */
async function storedMatch(): Promise<MatchKeys> {
  let stored: MatchKeys = {};
  try {
    stored = (JSON.parse(localStorage.getItem(MATCH_KEY) || '{}') || {}) as MatchKeys;
  } catch {
    return {};
  }
  if (!Object.keys(stored).length) return {};
  const shopHashes = new Set<string>();
  for (const phone of SHOP_PHONES) shopHashes.add(await sha256(phone));
  for (const email of SHOP_EMAILS) shopHashes.add(await sha256(email));
  if (!stored.ph || shopHashes.has(stored.ph)) {
    forgetMatch();
    return {};
  }
  if (stored.em && shopHashes.has(stored.em)) delete stored.em;
  return stored;
}

async function buildUserData(typedIn?: { name?: string; phone?: string; email?: string; district?: string }): Promise<ServerEventPayload['user_data']> {
  const externalId = getConsistentExternalId();
  // Under the shop's own number it is a test order: nothing typed with it is a customer's.
  const testOrder = isShopPhone(typedIn?.phone);
  if (testOrder) forgetMatch();
  const userData = testOrder ? undefined : typedIn;

  const result: ServerEventPayload['user_data'] = {
    client_user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
    fbc: getFbc(),
    fbp: getFbp(),
    external_id: externalId || undefined,
    fpc_id: getFirstPartyCookie(),
    ttclid: getTtclid(),
  };

  const email = customerEmail(userData?.email);
  if (email) {
    result.em = await sha256(email);
  }
  if (userData?.phone) {
    const normalized = normalizePhone(userData.phone);
    if (normalized) {
      result.ph = await sha256(normalized);
      result.ph_tt = await sha256('+' + normalized);
    }
  }
  if (userData?.name) {
    const parts = userData.name.trim().split(/\s+/);
    if (parts[0]) result.fn = await sha256(parts[0].toLowerCase());
    if (parts.length > 1) result.ln = await sha256(parts.slice(1).join(' ').toLowerCase());
  }
  // Raw: the server turns the Bengali district into the roman name Meta matches on.
  if (userData?.district) {
    result.city = userData.district.trim();
  }
  result.country = 'BD';

  const typed: MatchKeys = { em: result.em, ph: result.ph, ph_tt: result.ph_tt, fn: result.fn, ln: result.ln, city: result.city };
  if (typed.ph) {
    const before = await storedMatch();
    try {
      // Another phone is another customer: nothing of the one before stays with it.
      localStorage.setItem(MATCH_KEY, JSON.stringify({ ...(before.ph === typed.ph ? before : {}), ...JSON.parse(JSON.stringify(typed)) }));
    } catch { /* storage blocked: this event still carries them */ }
  } else {
    // Only fill what this event lacks; anything typed now wins.
    for (const [key, value] of Object.entries(await storedMatch()) as [keyof MatchKeys, string][]) {
      if (value && !result[key]) result[key] = value;
    }
  }

  return result;
}

// ── Event Quality Logging ──

function logEventQuality(eventName: string, userData: ServerEventPayload['user_data']) {
  if (import.meta.env.DEV) {
    console.log(
      `%c[Event Quality] ${eventName}`,
      'color:#f59e0b;font-weight:bold',
      {
        event_name: eventName,
        external_id: userData.external_id ? '✅' : '❌',
        hashed_email: !!userData.em,
        hashed_phone: !!userData.ph,
        fbc: !!userData.fbc,
        fbp: !!userData.fbp,
        ttclid: !!userData.ttclid,
        fpc_id: !!userData.fpc_id,
      }
    );
  }
}

// ── Retry queue ──
const retryQueue: { platform: 'facebook' | 'tiktok'; body: Record<string, unknown>; retries: number }[] = [];
let retryTimer: ReturnType<typeof setTimeout> | null = null;

function processRetryQueue() {
  retryTimer = null;
  const batch = retryQueue.splice(0, 5);
  batch.forEach(async (item) => {
    try {
      const res = await fetch(`${API_BASE}/api/track/${item.platform}.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item.body),
        keepalive: true,
      });
      void res.text().catch(() => {}); // drain: an unread body keeps the request "in flight" and the page never reaches network idle
      if (!res.ok && item.retries < MAX_RETRIES) {
        retryQueue.push({ ...item, retries: item.retries + 1 });
      }
    } catch {
      if (item.retries < MAX_RETRIES) {
        retryQueue.push({ ...item, retries: item.retries + 1 });
      }
    }
  });
  if (retryQueue.length > 0 && !retryTimer) {
    retryTimer = setTimeout(processRetryQueue, RETRY_DELAY);
  }
}

async function sendServerEvent(platform: 'facebook' | 'tiktok', payload: ServerEventPayload) {
  const body: Record<string, unknown> = { ...payload };

  if (import.meta.env.DEV) {
    console.log(`%c[CAPI → ${platform}] ${payload.event_name}`, 'color:#ec4899;font-weight:bold', {
      event_id: payload.event_id,
      custom_data: payload.custom_data,
    });
  }

  try {
    const res = await fetch(`${API_BASE}/api/track/${platform}.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
    });
    // Drain the body: an unread fetch body leaves the request "in flight" in the
    // browser, so the page never reaches network idle (Lighthouse then keeps
    // tracing until its 45 s cap and counts every late tag in the score).
    void res.text().catch(() => {});

    if (!res.ok) {
      retryQueue.push({ platform, body, retries: 0 });
      if (!retryTimer) retryTimer = setTimeout(processRetryQueue, RETRY_DELAY);
    }
  } catch {
    retryQueue.push({ platform, body, retries: 0 });
    if (!retryTimer) retryTimer = setTimeout(processRetryQueue, RETRY_DELAY);
  }
}

export async function sendFacebookCAPI(eventName: string, eventId: string, userData?: { name?: string; phone?: string; email?: string; district?: string }, customData?: ServerEventPayload['custom_data']) {
  const config = await trackingConfigReady();
  // Only the id gates CAPI: the "enabled" toggle is the site's own pixel script, which is off when GTM loads the pixel.
  if (!config.fbPixelId) return;

  if (isDuplicateEvent(`fb:${eventName}`, eventId)) return;
  if (!isValidEventId(eventId)) return;

  const builtUserData = await buildUserData(userData);
  logEventQuality(eventName, builtUserData);

  const payload: ServerEventPayload = {
    event_name: eventName,
    event_id: eventId,
    event_time: Math.floor(Date.now() / 1000),
    user_data: { ...builtUserData, ph_tt: undefined },
    custom_data: customData ? { ...customData, currency: customData.currency || 'BDT' } : undefined,
    page_url: typeof window !== 'undefined' ? window.location.href : undefined,
  };

  sendServerEvent('facebook', payload);
}

export async function sendTikTokCAPI(eventName: string, eventId: string, userData?: { name?: string; phone?: string; email?: string; district?: string }, customData?: ServerEventPayload['custom_data']) {
  const config = await trackingConfigReady();
  if (!config.tiktokPixelId) return;

  if (isDuplicateEvent(`tt:${eventName}`, eventId)) return;
  if (!isValidEventId(eventId)) return;

  const builtUserData = await buildUserData(userData);

  const payload: ServerEventPayload = {
    event_name: eventName,
    event_id: eventId,
    event_time: Math.floor(Date.now() / 1000),
    user_data: { ...builtUserData, ph: builtUserData.ph_tt, ph_tt: undefined },
    custom_data: customData ? { ...customData, currency: customData.currency || 'BDT' } : undefined,
    page_url: typeof window !== 'undefined' ? window.location.href : undefined,
  };

  sendServerEvent('tiktok', payload);
}

let lastMetaIdentified = '';
/** Meta advanced matching: the hashed phone/email for the browser's own copies, once per value. */
export async function identifyMeta(phone: string, email?: string) {
  if (isShopPhone(phone)) return;
  const normalized = normalizePhone(phone);
  if (!normalized || typeof window === 'undefined') return;
  const key = normalized + '|' + (email || '');
  if (key === lastMetaIdentified) return;
  lastMetaIdentified = key;
  const config = await trackingConfigReady();
  const fbq = (window as unknown as { fbq?: ((...a: unknown[]) => void) & { instance?: { pixelsByID?: Record<string, { userData?: Record<string, string> }> } } }).fbq;
  if (!config.fbPixelId || !fbq) return;
  const ids: Record<string, string> = { ph: await sha256(normalized) };
  const cleanEmail = customerEmail(email);
  if (cleanEmail) ids.em = await sha256(cleanEmail);
  // The library ignores a second init of a pixel it already runs ("Duplicate Pixel ID"), so the
  // details go onto the running one; before it has loaded, the init waits in its queue.
  const running = fbq.instance?.pixelsByID?.[config.fbPixelId];
  if (running) Object.assign((running.userData ??= {}), ids);
  else fbq('init', config.fbPixelId, ids);
}

let lastIdentified = '';
/** TikTok advanced matching: a validated phone (E.164 "+8801…") and optional email, hashed, once per value. */
export async function identifyTikTok(phone: string, email?: string) {
  if (isShopPhone(phone)) return;
  const normalized = normalizePhone(phone);
  if (!normalized || typeof window === 'undefined' || !window.ttq) return;
  const key = normalized + '|' + (email || '');
  if (key === lastIdentified) return;
  lastIdentified = key;
  const ids: Record<string, string> = { phone_number: await sha256('+' + normalized) };
  const cleanEmail = customerEmail(email);
  if (cleanEmail) ids.email = await sha256(cleanEmail);
  const fpc = getFirstPartyCookie();
  if (fpc) ids.external_id = await sha256(fpc);
  (window.ttq as unknown as { identify: (v: Record<string, string>) => void }).identify(ids);
}

/** Fire both CAPI endpoints for a given event */
export function sendServerSideEvent(eventName: string, eventId: string, userData?: { name?: string; phone?: string; email?: string; district?: string }, customData?: ServerEventPayload['custom_data']) {
  if (isStaffBrowser()) return; // the relays would drop it anyway
  sendFacebookCAPI(eventName, eventId, userData, customData);
  sendTikTokCAPI(eventName, eventId, userData, customData);
}
