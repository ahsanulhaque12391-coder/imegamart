import { describe, expect, it } from 'vitest';
import { paymentOptions, walletSendAmount, paymentMethodLabel, WALLET_METHODS } from '@/lib/paymentMethods';
import type { PaymentSettings } from '@/lib/siteSettings';

const numbers: PaymentSettings = {
  paymentNumber: '', bkashNumber: '01711000001', nagadNumber: '01711000002', rocketNumber: '01711000003', upayNumber: '01711000004',
  bkashChargePercent: 1.49, nagadChargeFlat: 11.49, rocketChargePercent: 1.8, upayChargePercent: 0,
};
const byId = (opts: ReturnType<typeof paymentOptions>) => Object.fromEntries(opts.map((o) => [o.id, o]));

describe('payment options', () => {
  it('lists all four wallets with their official spelling', () => {
    expect([...WALLET_METHODS]).toEqual(['bkash', 'nagad', 'rocket', 'upay']);
    expect(paymentMethodLabel('upay', 'COD')).toBe('upay');
  });

  it('a wallet that is on and has a receiving number is available as Send Money', () => {
    const o = byId(paymentOptions({}, numbers));
    for (const id of ['bkash', 'nagad', 'rocket', 'upay']) expect(o[id]).toMatchObject({ available: true, mode: 'manual' });
    expect(o.cod).toMatchObject({ available: true, mode: 'cod' });
  });

  it('an admin-disabled wallet is shown as unavailable, not hidden', () => {
    const o = byId(paymentOptions({ nagad: { enabled: false } }, numbers));
    expect(o.nagad).toMatchObject({ available: false, reason: 'disabled' });
  });

  it('a wallet without a receiving number is unavailable', () => {
    const o = byId(paymentOptions({}, { ...numbers, upayNumber: '  ' }));
    expect(o.upay).toMatchObject({ available: false, reason: 'no_number' });
  });

  it('bKash with its merchant gateway on is a gateway option and needs no number', () => {
    const o = byId(paymentOptions({ bkash: { enabled: true, payment_type: 'merchant' } }, { ...numbers, bkashNumber: '' }));
    expect(o.bkash).toMatchObject({ available: true, mode: 'gateway' });
  });

  it('switching COD off removes it; nothing else is routed elsewhere', () => {
    const o = byId(paymentOptions({ cod: { enabled: false } }, numbers));
    expect(o.cod).toBeUndefined();
    expect(Object.keys(o)).toEqual(['bkash', 'nagad', 'rocket', 'upay']);
  });

  it('upay adds only the charge the shop configured (0 by default)', () => {
    expect(walletSendAmount('upay', 1220, numbers)).toBe(1220);
    expect(walletSendAmount('upay', 1000, { ...numbers, upayChargePercent: 1.5 })).toBe(1015);
  });
});
