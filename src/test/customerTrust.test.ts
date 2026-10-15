import { describe, it, expect } from 'vitest';
import { summariseTrust, trustTone } from '@/pages/admin/orders/CustomerTrust';
import type { CourierFraudResult } from '@/lib/courierFraudCheck';

const base = { totalDelivered: 0, totalReturned: 0, totalPartial: 0, totalCancelled: 0, totalParcels: 0, deliveryRate: 0, returnRate: 0, flagged: false };

describe('customer trust from courier history', () => {
  it('is unknown when no courier could answer', () => {
    expect(summariseTrust([])).toBeNull();
    expect(summariseTrust([{ ...base, source: 'steadfast', available: false }])).toBeNull();
  });

  it('uses the Steadfast delivered share and grades it', () => {
    const t = summariseTrust([{ ...base, source: 'steadfast', available: true, totalDelivered: 9, totalParcels: 10 }])!;
    expect(t.rate).toBe(90);
    expect(trustTone(t)).toBe('good');
    expect(trustTone({ ...t, rate: 60 })).toBe('mid');
    expect(trustTone({ ...t, rate: 30 })).toBe('bad');
  });

  it('falls back to the Pathao rating, and any flag wins', () => {
    const p = summariseTrust([{ ...base, source: 'pathao', available: true, rating: 'good_customer' }])!;
    expect(p.rate).toBeNull();
    expect(trustTone(p)).toBe('good');
    const flagged = summariseTrust([
      { ...base, source: 'steadfast', available: true, totalDelivered: 10, totalParcels: 10 },
      { ...base, source: 'pathao', available: true, rating: 'fraud_customer', flagged: true },
    ])!;
    expect(trustTone(flagged)).toBe('bad');
  });
});
