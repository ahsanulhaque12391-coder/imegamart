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

/** Synchronous SHA256 hash using pre-computed cache */
export function sha256Sync(input: string): string {
  return hashCache.get(input?.trim().toLowerCase()) || '';
}

/** Pre-hash common user data fields for Advanced Matching */
export async function prehashUserData(data: { email?: string; phone?: string; name?: string }) {
  const tasks: Promise<void>[] = [];
  if (data.email) tasks.push(sha256(data.email.trim().toLowerCase()).then(() => {}));
  if (data.phone) {
    const normalized = normalizePhoneForHash(data.phone);
    tasks.push(sha256(normalized).then(() => {}));
  }
  if (data.name) {
    const parts = data.name.trim().split(/\s+/);
    if (parts[0]) tasks.push(sha256(parts[0].toLowerCase()).then(() => {}));
    if (parts.length > 1) tasks.push(sha256(parts.slice(1).join(' ').toLowerCase()).then(() => {}));
  }
  await Promise.all(tasks);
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

const FPC_NAME = '_imm_uid';
const FPC_EXPIRY_DAYS = 365;

/** Get or create a persistent first-party user cookie for cross-session tracking */
export function getFirstPartyCookie(): string {
  if (typeof document === 'undefined') return '';

  const match = document.cookie.match(new RegExp('(?:^|; )' + FPC_NAME + '=([^;]*)'));
  if (match) return decodeURIComponent(match[1]);

  const uid = generateFpcId();
  setFirstPartyCookie(uid);
  return uid;
}

function setFirstPartyCookie(value: string): void {
  const expires = new Date(Date.now() + FPC_EXPIRY_DAYS * 86400000).toUTCString();
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${FPC_NAME}=${encodeURIComponent(value)}; expires=${expires}; path=/; SameSite=Lax${secure}`;
}

function generateFpcId(): string {
  const ts = Date.now().toString(36);
  const r1 = Math.random().toString(36).substring(2, 10);
  const r2 = Math.random().toString(36).substring(2, 6);
  return `${ts}.${r1}.${r2}`;
}

/** Get _fbc (Facebook click ID) from URL or cookie */
export function getFbc(): string | undefined {
  if (typeof document === 'undefined') return undefined;

  try {
    const url = new URL(window.location.href);
    const fbclid = url.searchParams.get('fbclid');
    if (fbclid) {
      const fbc = `fb.1.${Date.now()}.${fbclid}`;
      const expires = new Date(Date.now() + 90 * 86400000).toUTCString();
      const secure = location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = `_fbc=${encodeURIComponent(fbc)}; expires=${expires}; path=/; SameSite=Lax${secure}`;
      return fbc;
    }
  } catch { /* ignore */ }

  const match = document.cookie.match(/(?:^|; )_fbc=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : undefined;
}

/** Get _fbp (Facebook browser ID) cookie */
export function getFbp(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const match = document.cookie.match(/(?:^|; )_fbp=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : undefined;
}

/** Get TikTok click ID from URL params */
export function getTtclid(): string | undefined {
  try {
    const url = new URL(window.location.href);
    const ttclid = url.searchParams.get('ttclid');
    if (ttclid) {
      const expires = new Date(Date.now() + 90 * 86400000).toUTCString();
      const secure = location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = `_ttclid=${encodeURIComponent(ttclid)}; expires=${expires}; path=/; SameSite=Lax${secure}`;
      return ttclid;
    }
  } catch { /* ignore */ }

  const match = document.cookie?.match(/(?:^|; )_ttclid=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : undefined;
}
