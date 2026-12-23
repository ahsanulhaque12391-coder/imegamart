import { describe, it, expect, beforeEach, vi } from 'vitest';
import { identifyMeta, sendFacebookCAPI } from '@/lib/serverTracking';

type Body = { event_name: string; user_data: Record<string, string | undefined> };

describe('remembered match keys', () => {
  let bodies: Body[];
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('imegamart_tracking', JSON.stringify({ fbPixelId: '1686401559576057' }));
    bodies = [];
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return Promise.resolve(new Response('{}'));
    }));
  });

  it('carries the phone typed at checkout on later events from the same browser', async () => {
    await sendFacebookCAPI('InitiateCheckout', 'evt-checkout-1', { phone: '01712345678', name: 'Rahim Uddin', district: 'ঢাকা' });
    await sendFacebookCAPI('ViewContent', 'evt-view-0001');
    const checkout = bodies.find((b) => b.event_name === 'InitiateCheckout');
    const view = bodies.find((b) => b.event_name === 'ViewContent');
    expect(view?.user_data.ph).toBe(checkout?.user_data.ph);
    expect(view?.user_data.fn).toBe(checkout?.user_data.fn);
    expect(view?.user_data.city).toBe('ঢাকা');
    expect(view?.user_data.ph).toMatch(/^[0-9a-f]{64}$/); // hashed, never the number
  });

  it('sends nothing extra for a visitor who never typed anything', async () => {
    await sendFacebookCAPI('ViewContent', 'evt-view-0002');
    expect(bodies[0].user_data.ph).toBeUndefined();
  });

  const sent = (event: string) => bodies.find((b) => b.event_name === event)!.user_data;
  const personal = ['ph', 'em', 'fn', 'ln', 'city'];

  it("takes nothing from a test order under the shop's own number, then or later", async () => {
    await sendFacebookCAPI('AddPaymentInfo', 'evt-test-0001', { phone: '01775242690', name: 'Test Order', email: 'owner@example.com', district: 'ঢাকা' });
    await sendFacebookCAPI('PageView', 'evt-test-0002');
    for (const key of personal) {
      expect(sent('AddPaymentInfo')[key]).toBeUndefined();
      expect(sent('PageView')[key]).toBeUndefined();
    }
  });

  it('forgets what a test order left in the browser before', async () => {
    localStorage.setItem('imm_match', JSON.stringify({ em: 'a'.repeat(64), fn: 'b'.repeat(64), ln: 'c'.repeat(64), city: 'ঢাকা' }));
    await sendFacebookCAPI('PageView', 'evt-left-0001');
    for (const key of personal) expect(sent('PageView')[key]).toBeUndefined();
    expect(localStorage.getItem('imm_match')).toBeNull();
  });

  it("does not put one customer's email under the next one's phone", async () => {
    await sendFacebookCAPI('AddPaymentInfo', 'evt-two-0001', { phone: '01712345678', name: 'Rahim Uddin', email: 'rahim@example.com' });
    await sendFacebookCAPI('AddShippingInfo', 'evt-two-0002', { phone: '01812345679', name: 'Karima' });
    await sendFacebookCAPI('PageView', 'evt-two-0003');
    expect(sent('PageView').ph).toBe(sent('AddShippingInfo').ph);
    expect(sent('PageView').em).toBeUndefined();
    expect(sent('PageView').ln).toBeUndefined();
  });

  it("puts the phone and email on Meta's running pixel, which ignores a second init", async () => {
    const userData: Record<string, string> = { external_id: 'visitor-1' };
    const fbq = Object.assign(vi.fn(), { instance: { pixelsByID: { '1686401559576057': { userData } } } });
    vi.stubGlobal('fbq', fbq);
    await identifyMeta('01912345670', 'rahima@example.com');
    expect(fbq).not.toHaveBeenCalled();
    expect(userData.external_id).toBe('visitor-1');
    expect(userData.ph).toMatch(/^[0-9a-f]{64}$/);
    expect(userData.em).toMatch(/^[0-9a-f]{64}$/);
  });
});
