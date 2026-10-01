import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  storePayPulsePending, getPayPulsePending, clearPayPulsePending,
  claimPurchaseTracking, fetchPaymentStatus, POLL_DELAYS_MS,
  type PayPulsePendingOrder,
} from '@/services/paypulseService';

const order: PayPulsePendingOrder = {
  orderId: 'IMM-1001',
  customerName: 'Test Customer',
  customerPhone: '01712345678',
  district: 'Dhaka',
  address: 'House 1, Road 2',
  items: [{ productId: 'p1', productName: 'Thing', quantity: 2, price: 500 }],
  subtotal: 1000, delivery: 80, discount: 0, total: 1080,
  payment: 'bkash',
};

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('pending order across the redirect', () => {
  it('round-trips the order summary', () => {
    storePayPulsePending(order);
    expect(getPayPulsePending()).toEqual(order);
  });

  it('is empty before anything is stored, and after clearing', () => {
    expect(getPayPulsePending()).toBeNull();
    storePayPulsePending(order);
    clearPayPulsePending();
    expect(getPayPulsePending()).toBeNull();
  });

  it('survives corrupt storage without throwing', () => {
    sessionStorage.setItem('paypulse_pending_order', '{not json');
    expect(getPayPulsePending()).toBeNull();
  });

  it('keeps the phone out of any URL — it lives only in sessionStorage', () => {
    storePayPulsePending(order);
    const stored = sessionStorage.getItem('paypulse_pending_order') ?? '';
    expect(stored).toContain(order.customerPhone);
    // Nothing writes it to the address bar on the way out.
    expect(window.location.search).not.toContain(order.customerPhone);
  });
});

describe('purchase reporting is claimed exactly once', () => {
  it('lets the first caller report and refuses every repeat', () => {
    expect(claimPurchaseTracking('IMM-1001')).toBe(true);
    expect(claimPurchaseTracking('IMM-1001')).toBe(false);
    expect(claimPurchaseTracking('IMM-1001')).toBe(false);
  });

  it('tracks different orders independently', () => {
    expect(claimPurchaseTracking('IMM-1001')).toBe(true);
    expect(claimPurchaseTracking('IMM-1002')).toBe(true);
    expect(claimPurchaseTracking('IMM-1001')).toBe(false);
  });

  it('survives a reload: the claim is persisted, not in-memory', () => {
    claimPurchaseTracking('IMM-1001');
    // A fresh page load reads the same localStorage.
    expect(claimPurchaseTracking('IMM-1001')).toBe(false);
  });

  it('refuses an empty order id rather than claiming a blank key', () => {
    expect(claimPurchaseTracking('')).toBe(false);
  });

  it('does not grow without bound', () => {
    for (let i = 0; i < 60; i++) claimPurchaseTracking(`IMM-${i}`);
    const seen = JSON.parse(localStorage.getItem('paypulse_purchase_tracked') ?? '[]') as string[];
    expect(seen.length).toBeLessThanOrEqual(40);
    // The most recent are the ones worth remembering.
    expect(seen).toContain('IMM-59');
  });
});

describe('status lookups', () => {
  it('sends the order reference and phone, and nothing else', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, orderId: 'IMM-1001', state: 'paid', paymentStatus: 'paid' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const status = await fetchPaymentStatus('IMM-1001', '01712345678');
    expect(status?.state).toBe('paid');

    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('/api/paypulse/status.php?');
    expect(url).toContain('order=IMM-1001');
    expect(url).toContain('phone=01712345678');
  });

  it('strips anything that is not an order reference or a digit', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, state: 'pending' }) });
    vi.stubGlobal('fetch', fetchMock);

    await fetchPaymentStatus("IMM-1001' OR 1=1", '+880 1712-345678');
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('order=IMM-1001OR11');
    expect(url).toContain('phone=8801712345678');
  });

  it('refuses to call the server without both halves of the credential', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    expect(await fetchPaymentStatus('IMM-1001', '')).toBeNull();
    expect(await fetchPaymentStatus('', '01712345678')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns null on a 404 rather than inventing a state', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404, json: async () => ({ success: false }) }));
    expect(await fetchPaymentStatus('IMM-9999', '01712345678')).toBeNull();
  });

  it('returns null when the network fails — never a failure verdict', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await fetchPaymentStatus('IMM-1001', '01712345678')).toBeNull();
  });

  it('ignores a body that does not claim success', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ state: 'paid' }) }));
    expect(await fetchPaymentStatus('IMM-1001', '01712345678')).toBeNull();
  });
});

describe('polling is bounded', () => {
  it('gives up after a fixed number of attempts', () => {
    expect(POLL_DELAYS_MS.length).toBeGreaterThan(0);
    expect(POLL_DELAYS_MS.length).toBeLessThanOrEqual(15);
  });

  it('waits at least a second between attempts', () => {
    expect(Math.min(...POLL_DELAYS_MS)).toBeGreaterThanOrEqual(1000);
  });

  // PayPulse gives up on automatic verification at 120s and hands the payment
  // to the merchant's manual queue. Stopping before that would tell a customer
  // we are still confirming when the answer was moments away; running far past
  // it would poll for a verdict that is no longer coming.
  it('covers the 120-second verification window PayPulse allows, and stops near it', () => {
    const total = POLL_DELAYS_MS.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(110_000);
    expect(total).toBeLessThanOrEqual(150_000);
  });

  it('backs off rather than polling at a flat rate', () => {
    expect(POLL_DELAYS_MS[POLL_DELAYS_MS.length - 1]).toBeGreaterThan(POLL_DELAYS_MS[0]);
  });
});
