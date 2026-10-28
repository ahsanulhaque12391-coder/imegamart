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
 *
 * Every request also carries a timeout (FIX-02 §3.2): on a stalled mobile
 * network a spinner must end, and the UI then shows a friendly network error.
 */

/** Default per-request timeout. Order creation uses a longer one (see services/api.ts). */
export const REQUEST_TIMEOUT_MS = 15000;

/** A request that never reached the server, or was abandoned: offline, DNS, CORS, timeout. */
export class NetworkError extends Error {
  readonly cause?: unknown;
  constructor(message = 'Network error', cause?: unknown) {
    super(message);
    this.name = 'NetworkError';
    this.cause = cause;
  }
}

/** fetch() itself failed (TypeError), or the request was aborted / timed out. */
export function isNetworkError(err: unknown): boolean {
  if (err instanceof NetworkError) return true;
  if (err instanceof TypeError) return true;
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: unknown }).name);
    return name === 'AbortError' || name === 'TimeoutError' || name === 'NetworkError';
  }
  return false;
}

/**
 * A signal that aborts after `ms`, or when the caller's own signal aborts.
 * Uses AbortSignal.any/timeout where they exist (Chrome 116+, Safari 17.4+)
 * and a manual controller elsewhere.
 */
export function timeoutSignal(ms: number, signal?: AbortSignal | null): AbortSignal {
  const AS = typeof AbortSignal !== 'undefined' ? AbortSignal : undefined;
  if (AS && typeof AS.any === 'function' && typeof AS.timeout === 'function') {
    return AS.any(signal ? [signal, AS.timeout(ms)] : [AS.timeout(ms)]);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), ms);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
  }
  controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  return controller.signal;
}

/** `fetch` that gives up after `ms` and rejects with a NetworkError for any transport failure. */
export async function fetchWithTimeout(input: string, init: RequestInit = {}, ms = REQUEST_TIMEOUT_MS): Promise<Response> {
  try {
    return await fetch(input, { ...init, signal: timeoutSignal(ms, init.signal) });
  } catch (err) {
    if (isNetworkError(err)) throw new NetworkError(err instanceof Error ? err.message : 'Network error', err);
    throw err;
  }
}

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
export function authFetch(input: string, init: RequestInit = {}, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  if (MUTATING_METHODS.has(method)) {
    const csrf = readCsrfToken();
    if (csrf) headers.set('X-CSRF-Token', csrf);
  }
  return fetchWithTimeout(input, { ...init, credentials: 'include', headers }, timeoutMs);
}
