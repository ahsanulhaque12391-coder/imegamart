import { describe, it, expect, beforeEach, vi } from 'vitest';
import { sendFacebookCAPI } from '@/lib/serverTracking';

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
});
