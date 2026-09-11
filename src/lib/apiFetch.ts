/**
 * C1 stage 2 — cookie-based auth fetch helpers.
 *
 * Auth now rides on the httpOnly session cookies (`im_admin_token` /
 * `im_customer_token`) that the PHP backend sets on login. They are sent
 * automatically whenever a request uses `credentials: 'include'`, so the
 * frontend no longer reads or stores the raw token (closes the XSS token-theft
 * path from C1).
 *
 * For state-changing requests we echo the readable `im_csrf` cookie in the
 * `X-CSRF-Token` header. The backend ignores it until `CSRF_ENFORCE` is turned
 * on (stage 3), so sending it now is harmless and forward-compatible.
 */

/** Read the non-httpOnly CSRF token the backend set alongside the session cookie. */
export function readCsrfToken(): string {
  if (typeof document === 'undefined') return '';
  const match = document.cookie.match(/(?:^|;\s*)im_csrf=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'DELETE', 'PATCH']);

/**
 * `fetch` with the session cookie attached (`credentials: 'include'`) and, for
 * mutating requests, the CSRF header. Drop-in replacement for authenticated
 * calls that previously sent an `Authorization: Bearer <token>` header.
 * Caller-supplied headers (e.g. `Content-Type`) are preserved.
 */
export function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  if (MUTATING_METHODS.has(method)) {
    const csrf = readCsrfToken();
    if (csrf) headers.set('X-CSRF-Token', csrf);
  }
  return fetch(input, { ...init, credentials: 'include', headers });
}
