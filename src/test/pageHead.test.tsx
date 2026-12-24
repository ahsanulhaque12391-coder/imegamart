import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { matchPath, MemoryRouter, Route, Routes } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CartProvider } from '@/contexts/CartContext';
import { CustomerAuthProvider } from '@/contexts/CustomerAuthContext';
import { MobileMenuProvider } from '@/contexts/MobileMenuContext';
import { PUBLIC_PAGES } from '@/publicPages';
// What boot.php puts in the first HTML.
import sent from '../../public/api/utils/page_head.json';

const heads = sent.head as unknown as Record<string, [string, string]>;
const robots = sent.private as Record<string, string>;
const INDEXED = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
/** The two texts of a category page as the server writes them (categoryPageHead). */
const php = readFileSync('public/api/utils/page_head.php', 'utf8');
const sentForCategory = (key: string, name: string) => new RegExp(`'${key}' => "([^"]+)"`).exec(php)![1].replace("{$category['name']}", name);

const meta = (name: string) => document.head.querySelector(`meta[name="${name}"]`)?.getAttribute('content');
const head = () => ({ title: document.title, description: meta('description'), canonical: document.head.querySelector('link[rel="canonical"]')?.getAttribute('href') });

async function open(address: string) {
  const { path, Page } = PUBLIC_PAGES.find((page) => matchPath(page.path, address.split('?')[0]))!;
  await Page.load();
  return render(
    <HelmetProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CustomerAuthProvider><CartProvider><MobileMenuProvider>
          <MemoryRouter initialEntries={[address]}><Routes><Route path={path} element={<Page />} /><Route path="*" element={<p>Another page</p>} /></Routes></MemoryRouter>
        </MobileMenuProvider></CartProvider></CustomerAuthProvider>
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

  // The profile sends a visitor who is not signed in to the login page.
  it.each(Object.keys(heads).filter((path) => path !== '/profile'))('are the ones %s sets itself', async (path) => {
    await open(path);
    const [title, description] = heads[path];
    await waitFor(() => expect(head()).toEqual({ title, description, canonical: `https://immbd.com${path}` }));
    expect(meta('robots') ?? INDEXED).toBe(robots[path] ?? INDEXED);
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
    await open('/collections/Toys');
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(document.title).toBe('As it was sent');
    arrive(rows);
    await waitFor(() => expect(head()).toEqual({
      title: sentForCategory('title', 'Toys'), description: sentForCategory('description', 'Toys'), canonical: 'https://immbd.com/collections/toys',
    }));
    expect(meta('robots') ?? INDEXED).toBe(INDEXED);
  });

  it('say that a sorted or filtered view is no page of its own', async () => {
    await open('/collections/toys?sort=price_asc');
    await waitFor(() => expect(head().canonical).toBe('https://immbd.com/collections/toys'));
    expect(meta('robots')).toBe('noindex, follow');
  });

  it('are those of the whole shop for an old link to a category that does not exist', async () => {
    await open('/shop?cat=nothing');
    await waitFor(() => expect(head()).toEqual({ title: heads['/shop'][0], description: heads['/shop'][1], canonical: 'https://immbd.com/shop' }));
  });

  it.each(['/shop?cat=toys&sort=price_asc', '/shop?offer=1'])('are left to the page an old link leads to (%s)', async (address) => {
    const { findByText } = await open(address);
    await findByText('Another page');
  });
});
