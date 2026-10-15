import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TrackingScripts from '@/components/TrackingScripts';

// The owner removed the cookie banner: every visitor is measured.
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

  it('grants consent to every visitor', () => {
    render(<MemoryRouter><TrackingScripts /></MemoryRouter>);
    expect(consentDefault()).toBe('granted');
  });

  it('ignores an answer left over from the old banner', () => {
    localStorage.setItem('imegamart_cookie_consent', 'declined');
    render(<MemoryRouter><TrackingScripts /></MemoryRouter>);
    expect(consentDefault()).toBe('granted');
  });
});
