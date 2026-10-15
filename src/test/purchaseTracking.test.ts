import { describe, it, expect, beforeEach, vi } from 'vitest';
import { trackOrderPlaced } from '@/lib/pixelEvents';

/**
 * A placed order is not a purchase. The shop phones every customer, and only an
 * admin's confirmation makes the server send Purchase, so the browser must
 * never report one: a fake order would otherwise train the ad platforms.
 */

interface DlEntry { event?: string; ecommerce?: unknown; order_id?: string }

function dataLayer(): DlEntry[] {
  return (window as unknown as { dataLayer?: DlEntry[] }).dataLayer ?? [];
}

describe('order placed', () => {
  beforeEach(() => {
    localStorage.clear();
    (window as unknown as { dataLayer: DlEntry[] }).dataLayer = [];
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  it('sends no purchase from the browser', () => {
    const fbq = vi.fn();
    (window as unknown as { fbq: typeof fbq }).fbq = fbq;
    trackOrderPlaced('IM-1001', 1220, [{ id: '101', quantity: 2, price: 500 }]);
    expect(dataLayer().some((e) => e.event === 'purchase')).toBe(false);
    expect(fbq).not.toHaveBeenCalled();
  });

  it('leaves a non-conversion note GTM does not listen for', () => {
    trackOrderPlaced('IM-1002', 1220, [{ id: '101', quantity: 2 }]);
    expect(dataLayer().find((e) => e.event === 'order_placed')?.order_id).toBe('IM-1002');
  });
});
