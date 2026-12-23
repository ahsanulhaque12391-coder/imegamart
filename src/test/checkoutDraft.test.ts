import { beforeEach, describe, expect, it } from 'vitest';
import { clearCheckoutDraft, contactEmail, emptyDraft, loadCheckoutDraft, rememberDetails, saveCheckoutDraft } from '@/lib/checkoutDraft';

const typed = { ...emptyDraft, contact: 'rahim@example.com', lastName: 'রহিম', phone: '01712845630', address: 'House 7', city: 'Savar' };

describe('what the checkout remembers', () => {
  beforeEach(() => { sessionStorage.clear(); localStorage.clear(); });

  it('keeps what was typed for this tab, and nothing after an order', () => {
    expect(loadCheckoutDraft()).toEqual(emptyDraft);
    saveCheckoutDraft(typed);
    expect(loadCheckoutDraft()).toEqual(typed);
    rememberDetails(typed);
    clearCheckoutDraft();
    expect(loadCheckoutDraft()).toEqual(emptyDraft);
  });

  it('"Save this information for next time" brings the details back on the next visit, until it is unticked', () => {
    const saved = { ...typed, saveInfo: true };
    rememberDetails(saved);
    sessionStorage.clear(); // the browser was closed
    expect(loadCheckoutDraft()).toEqual(saved);
    rememberDetails({ ...saved, saveInfo: false });
    expect(loadCheckoutDraft()).toEqual(emptyDraft);
  });

  it('reads a draft of the form before 23 Dec 2026: phone and email apart, an apartment line, a list of cities', () => {
    const old = (more: Record<string, unknown>) => {
      sessionStorage.setItem('imegamart_checkout_draft', JSON.stringify({ name: 'Rahima Khatun', firstName: 'Rahima', lastName: 'Khatun', contact: '', phone: '01712845630', email: '', address: 'House 7', apartment: '', marketing: true, saveInfo: false, billingSame: true, ...more }));
      return loadCheckoutDraft();
    };
    expect(old({ area: 'savar-dhaka', district: 'ঢাকা', zone: 'sub_dhaka', apartment: '3B' })).toEqual({
      ...emptyDraft, contact: '01712845630', phone: '01712845630', firstName: 'Rahima', lastName: 'Khatun', address: 'House 7, 3B', city: 'Savar', emailOffers: true,
    });
    expect(old({ area: 'গাজীপুর', district: 'গাজীপুর', email: 'r@example.com', billingCity: 'keraniganj-dhaka' })).toMatchObject({ city: 'Gazipur', contact: 'r@example.com', billingCity: 'Keraniganj' });
    // It said "sub-area" and never which town: "Dhaka" would quote it the cheaper city rate.
    expect(old({ area: 'ঢাকা', district: 'ঢাকা', zone: 'sub_dhaka' }).city).toBe('');
  });

  it('survives a broken or blocked storage', () => {
    sessionStorage.setItem('imegamart_checkout_draft', '{oops');
    expect(loadCheckoutDraft()).toEqual(emptyDraft);
  });

  it('knows an email address from a number', () => {
    expect([contactEmail(' rahim@example.com '), contactEmail('01712845630'), contactEmail('rahim@'), contactEmail('')]).toEqual(['rahim@example.com', '', '', '']);
  });
});
