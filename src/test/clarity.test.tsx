import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TrackingScripts from '@/components/TrackingScripts';
import { setResolvedAdminBase } from '@/lib/adminPath';

type ClarityWindow = { clarity?: { q?: ArrayLike<unknown>[] } };

const setup = (config: object) => {
  localStorage.clear();
  localStorage.setItem('imegamart_tracking', JSON.stringify(config));
  document.getElementById('clarity-script')?.remove();
  delete (window as unknown as ClarityWindow).clarity;
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}'))));
  // Tracking starts on an idle callback; run it at once.
  vi.stubGlobal('requestIdleCallback', (cb: () => void) => { cb(); return 0; });
  render(<MemoryRouter><TrackingScripts /></MemoryRouter>);
};

describe('Microsoft Clarity', () => {
  beforeEach(() => localStorage.clear());

  it('loads the tag for a valid project id and passes the consent state', () => {
    setup({ clarityId: 'abcd1234ef', clarityEnabled: true });
    expect(document.getElementById('clarity-script')?.getAttribute('src')).toBe('https://www.clarity.ms/tag/abcd1234ef');
    const calls = ((window as unknown as ClarityWindow).clarity?.q ?? []).map((a) => Array.from(a));
    expect(calls).toContainEqual(['consentv2', { ad_Storage: 'granted', analytics_Storage: 'granted' }]);
  });

  it('loads nothing for a malformed id or when switched off', () => {
    setup({ clarityId: 'abc"><script>', clarityEnabled: true });
    expect(document.getElementById('clarity-script')).toBeNull();
    setup({ clarityId: 'abcd1234ef', clarityEnabled: false });
    expect(document.getElementById('clarity-script')).toBeNull();
  });

  it("never starts in the shop's own browser", () => {
    vi.stubGlobal('__immLive', false); // index.html, for a browser an admin has signed in on
    setup({ clarityId: 'abcd1234ef', clarityEnabled: true });
    expect(document.getElementById('clarity-script')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('never starts on a page that was loaded at the admin entry', () => {
    setResolvedAdminBase('/secret-admin');
    try {
      setup({ clarityId: 'abcd1234ef', clarityEnabled: true });
      expect(document.getElementById('clarity-script')).toBeNull();
    } finally {
      setResolvedAdminBase('');
    }
  });
});
