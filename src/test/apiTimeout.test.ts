import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchWithTimeout, isNetworkError, NetworkError, timeoutSignal } from '@/lib/apiFetch';
import { friendlyErrorMessage } from '@/lib/friendlyError';

const t = (k: string) => `[${k}]`;

afterEach(() => { vi.unstubAllGlobals(); });

describe('API timeout and network-error mapping', () => {
  it('gives up on a stalled request and reports a NetworkError', async () => {
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason ?? new DOMException('aborted', 'AbortError')));
    }));
    await expect(fetchWithTimeout('/api/x', {}, 30)).rejects.toBeInstanceOf(NetworkError);
  });

  it('maps a failed fetch (offline / DNS / CORS) to a NetworkError', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    await expect(fetchWithTimeout('/api/x')).rejects.toBeInstanceOf(NetworkError);
  });

  it('passes a normal response through', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{"ok":true}', { status: 200 })));
    const res = await fetchWithTimeout('/api/x');
    expect(res.status).toBe(200);
  });

  it('honours the caller\'s own abort signal', async () => {
    const ctrl = new AbortController();
    const sig = timeoutSignal(10_000, ctrl.signal);
    ctrl.abort();
    expect(sig.aborted).toBe(true);
  });

  it('recognises transport failures and nothing else', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError(new DOMException('x', 'AbortError'))).toBe(true);
    expect(isNetworkError(new Error('Order rejected.'))).toBe(false);
  });

  it('never shows technical text to a customer', () => {
    expect(friendlyErrorMessage(new TypeError('Failed to fetch'), t, 'error.orderFailed')).toBe('[error.network]');
    expect(friendlyErrorMessage(new Error("Unexpected token '<', \"<!DOCTYPE\" is not valid JSON"), t, 'error.orderFailed')).toBe('[error.network]');
    expect(friendlyErrorMessage(new Error('NetworkError when attempting to fetch resource.'), t, 'error.orderFailed')).toBe('[error.network]');
    expect(friendlyErrorMessage(new Error('This number is blocked.'), t, 'error.orderFailed')).toBe('This number is blocked.');
    expect(friendlyErrorMessage(new Error('HTTP 500'), t, 'error.orderFailed')).toBe('[error.orderFailed]');
  });
});
