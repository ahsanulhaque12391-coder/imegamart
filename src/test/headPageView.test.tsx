import { describe, it, expect, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TrackingScripts from '@/components/TrackingScripts';

type Entry = { event?: string; event_id?: string };

describe('head PageView', () => {
  it("reuses index.html's PageView id so the browser and server copies count once", async () => {
    localStorage.setItem('imegamart_tracking', JSON.stringify({ gtmId: 'GTM-TEST', gtmEnabled: true }));
    (window as unknown as { dataLayer: Entry[] }).dataLayer = [];
    (window as unknown as { __immFirstPageViewId?: string }).__immFirstPageViewId = 'head-pv-id-123';
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => { cb(); return 1; });
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}'))));
    render(<MemoryRouter><TrackingScripts /></MemoryRouter>);
    document.title = 'Changed';
    await waitFor(() => expect((window as unknown as { dataLayer: Entry[] }).dataLayer.some((e) => e.event === 'page_view')).toBe(true));
    const pv = (window as unknown as { dataLayer: Entry[] }).dataLayer.find((e) => e.event === 'page_view');
    expect(pv?.event_id).toBe('head-pv-id-123');
  });
});
