import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { captureClickIds, getClickIds, clearClickIds } from '@/lib/clickIds';

/**
 * Attribution correctness, not cosmetics: a wrong or stale click id sends the
 * wrong ad the credit for a sale, which quietly corrupts the store's own
 * reporting and ad spend.
 */
describe('ad click ids', () => {
  beforeEach(() => {
    localStorage.clear();
    clearClickIds();
    document.cookie = '_fbp=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  });
  afterEach(() => vi.useRealTimers());

  it('captures fbclid and ttclid from the landing URL', () => {
    captureClickIds('?fbclid=ABC123&ttclid=XYZ789&utm_source=fb');
    expect(getClickIds()).toMatchObject({ fbclid: 'ABC123', ttclid: 'XYZ789' });
  });

  it('builds fbc in the exact form Meta requires', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-29T00:00:00Z'));
    const ms = Date.now();
    captureClickIds('?fbclid=ABC123');
    expect(getClickIds().fbc).toBe(`fb.1.${ms}.ABC123`);
  });

  it('returns nothing when the visitor did not arrive from an ad', () => {
    captureClickIds('?utm_source=newsletter');
    expect(getClickIds()).toEqual({});
  });

  it('survives navigation away from the landing URL', () => {
    captureClickIds('?fbclid=ABC123');
    captureClickIds('');           // any later page has no query string
    captureClickIds('?page=2');
    expect(getClickIds().fbclid).toBe('ABC123');
  });

  it('lets a newer click replace an older one', () => {
    captureClickIds('?fbclid=FIRST');
    captureClickIds('?fbclid=SECOND');
    expect(getClickIds().fbclid).toBe('SECOND');
    expect(getClickIds().fbc).toContain('SECOND');
  });

  it('keeps each platform independent', () => {
    captureClickIds('?fbclid=ABC123');
    captureClickIds('?ttclid=XYZ789');
    expect(getClickIds()).toMatchObject({ fbclid: 'ABC123', ttclid: 'XYZ789' });
  });

  it('forgets a click older than the attribution window', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-01T00:00:00Z'));
    captureClickIds('?fbclid=STALE');
    expect(getClickIds().fbclid).toBe('STALE');

    // 8 days later: this click did not cause today's order.
    vi.setSystemTime(new Date('2026-09-09T00:00:01Z'));
    expect(getClickIds()).toEqual({});
  });

  it('ignores a value that is not a plausible click token', () => {
    captureClickIds('?fbclid=' + encodeURIComponent('<script>alert(1)</script>'));
    expect(getClickIds().fbclid).toBeUndefined();
  });

  it('picks up the Meta pixel cookie when the pixel has set one', () => {
    document.cookie = '_fbp=fb.1.1700000000000.987654321; path=/';
    captureClickIds('?fbclid=ABC123');
    expect(getClickIds().fbp).toBe('fb.1.1700000000000.987654321');
  });
});
