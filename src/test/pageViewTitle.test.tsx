import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TrackingScripts from '@/components/TrackingScripts';

type Entry = { event?: string; page_title?: string };
const pageViews = () => ((window as unknown as { dataLayer?: Entry[] }).dataLayer ?? []).filter((e) => e.event === 'page_view');

describe('page_view title', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('imegamart_tracking', JSON.stringify({ gtmId: 'GTM-TEST', gtmEnabled: true }));
    (window as unknown as { dataLayer: Entry[] }).dataLayer = [];
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => { cb(); return 1; });
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}'))));
    document.title = 'Home page';
  });

  it("waits for the new page's title instead of sending the previous one", async () => {
    render(<MemoryRouter initialEntries={['/product/x']}><TrackingScripts /></MemoryRouter>);
    expect(pageViews()).toHaveLength(0);
    document.title = 'Product X | I Mega Mart';
    await waitFor(() => expect(pageViews()).toHaveLength(1));
    expect(pageViews()[0].page_title).toBe('Product X | I Mega Mart');
  });
});
