import { readFileSync } from 'node:fs';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CartProvider } from '@/contexts/CartContext';
import { CustomerAuthProvider } from '@/contexts/CustomerAuthContext';
import ShopPage from '@/pages/ShopPage';
import ContactPage from '@/pages/ContactPage';
import FAQPage from '@/pages/FAQPage';
import AboutPage from '@/pages/AboutPage';
import TrackOrderPage from '@/pages/TrackOrderPage';
import TermsPage from '@/pages/TermsPage';
import ShippingPolicy from '@/pages/ShippingPolicy';
import ReturnPolicy from '@/pages/ReturnPolicy';
import RefundPolicy from '@/pages/RefundPolicy';
import PrivacyPolicy from '@/pages/PrivacyPolicy';

const PAGES: Record<string, ComponentType> = {
  '/shop': ShopPage, '/contact': ContactPage, '/faq': FAQPage, '/about': AboutPage, '/track-order': TrackOrderPage, '/terms': TermsPage,
  '/shipping-policy': ShippingPolicy, '/return-policy': ReturnPolicy, '/refund-policy': RefundPolicy, '/privacy-policy': PrivacyPolicy,
};

// What boot.php puts in the first HTML, read from its own list.
const php = readFileSync('public/api/utils/page_head.php', 'utf8');
const sent = Object.fromEntries([...php.matchAll(/'(\/[a-z-]+)' => \['([^']+)', '([^']+)'\]/g)].map(([, path, title, description]) => [path, { title, description }]));
const sentForCategory = (key: string, name: string) => new RegExp(`'${key}' => "([^"]+)"`).exec(php)![1].replace("{$category['name']}", name);

const head = () => ({
  title: document.title,
  description: document.head.querySelector('meta[name="description"]')?.getAttribute('content'),
  canonical: document.head.querySelector('link[rel="canonical"]')?.getAttribute('href'),
});

function open(address: string) {
  const Page = PAGES[address.split('?')[0]];
  return render(
    <HelmetProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CustomerAuthProvider><CartProvider><MemoryRouter initialEntries={[address]}><Page /></MemoryRouter></CartProvider></CustomerAuthProvider>
      </QueryClientProvider>
    </HelmetProvider>,
  );
}

describe('the title, description and address in the first HTML', () => {
  let categories: Promise<unknown>;
  beforeEach(() => {
    categories = Promise.resolve([{ id: 2, name: 'Toys', slug: 'toys', is_active: 1, sort_order: 1 }]);
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL) =>
      new Response(JSON.stringify(String(url).includes('categories.php') ? await categories : {}), { headers: { 'Content-Type': 'application/json' } })));
    document.title = 'As it was sent';
  });
  afterEach(() => { cleanup(); document.head.innerHTML = ''; vi.unstubAllGlobals(); });

  it('are known for every page listed here, and no other', () => {
    expect(Object.keys(sent).sort()).toEqual(Object.keys(PAGES).sort());
  });

  it.each(Object.keys(PAGES))('are the ones %s sets itself', async (path) => {
    open(path);
    await waitFor(() => expect(head()).toEqual({ ...sent[path], canonical: `https://immbd.com${path}` }));
  });

  it('are the ones the home page sets itself: index.html has them', () => {
    const plain = (file: string, tag: RegExp) => tag.exec(readFileSync(file, 'utf8'))![1].replace(/&amp;/g, '&');
    for (const tag of [/<title>([^<]+)<\/title>/, /<meta name="description"[^>]* content="([^"]+)"/]) {
      expect(plain('src/pages/Index.tsx', tag)).toBe(plain('index.html', tag));
    }
  });

  it('are the ones a category sets itself, which keeps them until it knows its name', async () => {
    let arrive: (rows: unknown) => void = () => undefined;
    const rows = await categories;
    categories = new Promise((resolve) => { arrive = resolve; });
    open('/shop?cat=toys');
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(document.title).toBe('As it was sent');
    arrive(rows);
    await waitFor(() => expect(head()).toEqual({
      title: sentForCategory('title', 'Toys'), description: sentForCategory('description', 'Toys'), canonical: 'https://immbd.com/shop?cat=toys',
    }));
  });

  it('are those of the whole shop for a category that does not exist', async () => {
    open('/shop?cat=nothing');
    await waitFor(() => expect(head()).toEqual({ ...sent['/shop'], canonical: 'https://immbd.com/shop' }));
  });
});
