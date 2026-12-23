import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TrackingScripts from '@/components/TrackingScripts';
import { HOME_TITLE } from '@/lib/homeTitle';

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

  it('knows the title index.html starts with', () => {
    expect(readFileSync('index.html', 'utf8')).toContain(`<title>${HOME_TITLE.replace('&', '&amp;')}</title>`);
  });

  it('does not take the home title that shows for a moment between two pages', async () => {
    document.title = 'Shop | I Mega Mart';
    render(<MemoryRouter initialEntries={['/product/x']}><TrackingScripts /></MemoryRouter>);
    document.title = HOME_TITLE;
    await new Promise((r) => setTimeout(r, 30));
    expect(pageViews()).toHaveLength(0);
    document.title = 'Product X | I Mega Mart';
    await waitFor(() => expect(pageViews()).toHaveLength(1));
    expect(pageViews()[0].page_title).toBe('Product X | I Mega Mart');
  });
});
