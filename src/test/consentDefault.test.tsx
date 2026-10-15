import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TrackingScripts from '@/components/TrackingScripts';

// The owner's rule: measured unless the visitor pressed Decline.
const consentDefault = () => {
  const entry = ((window as unknown as { dataLayer?: unknown[] }).dataLayer ?? [])
    .find((e) => e && typeof e === 'object' && (e as ArrayLike<unknown>)[0] === 'consent') as ArrayLike<unknown> | undefined;
  return (entry?.[2] as { ad_storage?: string } | undefined)?.ad_storage;
};

describe('consent default', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('imegamart_tracking', JSON.stringify({ gtmId: 'GTM-TEST', gtmEnabled: true }));
    (window as unknown as { dataLayer: unknown[] }).dataLayer = [];
    delete (window as unknown as { gtag?: unknown }).gtag;
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}'))));
  });

  it('grants consent to a visitor who has not answered the banner', () => {
    render(<MemoryRouter><TrackingScripts /></MemoryRouter>);
    expect(consentDefault()).toBe('granted');
  });

  it('denies it to a visitor who pressed Decline', () => {
    localStorage.setItem('imegamart_cookie_consent', 'declined');
    render(<MemoryRouter><TrackingScripts /></MemoryRouter>);
    expect(consentDefault()).toBe('denied');
  });
});
