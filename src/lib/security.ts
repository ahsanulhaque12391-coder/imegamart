/**
 * Comprehensive security utilities for the application.
 *
 * 1. XSS / Input sanitization
 * 2. CSRF token helpers
 * 3. Rate limiting (client-side throttle)
 * 4. Content Security Policy meta injection
 * 5. Security headers helper for .htaccess
 */

// ── 1. XSS & Input Sanitization ──

import DOMPurify from 'dompurify';

/** Decode HTML entities back to plain text (input must already be tag-free). */
function decodeEntities(str: string): string {
  if (!str) return '';
  // A <textarea> decodes entities without executing markup.
  const el = document.createElement('textarea');
  el.innerHTML = str;
  return el.value;
}

/**
 * Strip ALL markup from a plain-text field, returning safe plain text.
 *
 * Every call site feeds user-entered plain text (name, address, district,
 * transaction id) — none of it is rendered as HTML — so we remove all tags and
 * drop the contents of dangerous elements (script/style) via DOMPurify, then
 * decode entities so legitimate characters like `&` survive un-double-encoded.
 *
 * For rendering trusted rich HTML, add a dedicated helper with an allow-list
 * rather than loosening this one.
 */
export function sanitizeHTML(input: string): string {
  if (!input) return '';
  const stripped = DOMPurify.sanitize(input, {
    ALLOWED_TAGS: [],
    ALLOWED_ATTR: [],
    KEEP_CONTENT: true,
  });
  return decodeEntities(stripped);
}

/** Escape HTML entities to prevent injection in text content */
export function escapeHTML(str: string): string {
  const map: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;',
  };
  return str.replace(/[&<>"']/g, c => map[c] || c);
}

/** Validate and sanitize a URL — only allow http(s) */
export function sanitizeURL(url: string): string {
  try {
    const u = new URL(url, window.location.origin);
    if (!['http:', 'https:'].includes(u.protocol)) return '';
    return u.href;
  } catch {
    return '';
  }
}

/** Sanitize phone number — only digits, optional leading + */
export function sanitizePhone(phone: string): string {
  return phone.replace(/[^\d+]/g, '').slice(0, 15);
}

/** Sanitize email */
export function sanitizeEmail(email: string): string {
  return email.trim().toLowerCase().slice(0, 255);
}

// ── 2. CSRF Token ──

let _csrfToken: string | null = null;

export function generateCSRFToken(): string {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  _csrfToken = Array.from(array, b => b.toString(16).padStart(2, '0')).join('');
  sessionStorage.setItem('csrf_token', _csrfToken);
  return _csrfToken;
}

export function getCSRFToken(): string {
  if (_csrfToken) return _csrfToken;
  const stored = sessionStorage.getItem('csrf_token');
  if (stored) { _csrfToken = stored; return stored; }
  return generateCSRFToken();
}

export function validateCSRFToken(token: string): boolean {
  return token === getCSRFToken();
}

// ── 3. Client-side Rate Limiting (UX ONLY — NOT a security control) ──
//
// ⚠️ This is an in-memory, per-tab throttle. It is trivially bypassed (reload,
// new tab, direct API call) and MUST NOT be relied on for security. Authoritative
// rate limiting is enforced server-side in `public/api/middleware/rate_limit.php`.
// Use this only to reduce accidental duplicate submissions and improve UX.

const rateLimitMap = new Map<string, { count: number; resetAt: number }>();

/**
 * Client-side throttle check. See the warning above — advisory only.
 * @returns true if BLOCKED (throttle exceeded)
 */
export function isRateLimited(
  key: string,
  maxAttempts: number,
  windowMs: number,
): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(key);

  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }

  entry.count++;
  if (entry.count > maxAttempts) return true;
  return false;
}

// ── 4. Content Security Policy ──
// NOTE: CSP is enforced via .htaccess HTTP headers in production.
// Do NOT inject CSP meta tags — they conflict with server headers.

// ── 5. Security Headers (.htaccess) ──

export const SECURITY_HEADERS_HTACCESS = `
# ── Security Headers ──
<IfModule mod_headers.c>
  Header always set X-Content-Type-Options "nosniff"
  Header always set X-Frame-Options "SAMEORIGIN"
  Header always set X-XSS-Protection "1; mode=block"
  Header always set Referrer-Policy "strict-origin-when-cross-origin"
  Header always set Permissions-Policy "camera=(), microphone=(), geolocation=()"
  Header always set Strict-Transport-Security "max-age=31536000; includeSubDomains; preload"
</IfModule>
`;

// ── 6. Session Fingerprinting (detect session hijacking) ──

export function getSessionFingerprint(): string {
  const data = [
    navigator.userAgent,
    navigator.language,
    screen.width + 'x' + screen.height,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  ].join('|');

  // Simple hash
  let hash = 0;
  for (let i = 0; i < data.length; i++) {
    const char = data.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

// ── 7. Input length validation ──

export function validateInputLength(
  value: string,
  min: number,
  max: number,
): { valid: boolean; error?: string } {
  if (value.length < min) return { valid: false, error: `At least ${min} characters required` };
  if (value.length > max) return { valid: false, error: `At most ${max} characters allowed` };
  return { valid: true };
}

// ── 8. Honeypot field check (anti-bot) ──

export function isHoneypotFilled(value: string): boolean {
  return value.trim().length > 0;
}