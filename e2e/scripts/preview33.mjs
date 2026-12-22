import { chromium } from 'playwright';
import fs from 'node:fs';
const out = '/home/hatch/workspace/immbd-dev/preview';
fs.mkdirSync(out, { recursive: true });
const BASE = 'http://127.0.0.1:4187';
const ADMIN = '/ryp219q';
const branding = {
  heroTiles: [
    { enabled: true, title: 'Cash on Delivery', subtitle: 'সারাদেশে হোম ডেলিভারি', link: '/shop', image: '/brand/og-image-v2.png', tone: 'red' },
    { enabled: true, title: 'Track Your Order', subtitle: 'অর্ডার ট্র্যাক করুন', link: '/track-order', image: '', tone: 'navy' },
  ],
};
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1193/chrome-linux/chrome', args: ['--no-sandbox'] });
async function makePage(viewport, { loggedIn = true } = {}) {
  const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600, deviceScaleFactor: viewport.width < 600 ? 2 : 1 });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 300)));
  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.includes('admin-entry')) return json({ match: true, base: ADMIN });
    if (url.includes('settings.php')) return json({ success: true, site_branding: branding, hero_slides: JSON.stringify([{ id: 's1', title: 'Offer banner', subtitle: '', ctaText: '', ctaLink: '/shop', image: '/brand/og-image-v2.png', isActive: true }]) });
    if (url.includes('products')) return json({ success: true, data: [] });
    if (url.includes('categories')) return json({ success: true, data: [] });
    if (url.includes('action=dashboard')) return json({ success: true, data: { orderCount: 12, revenue: 8450, pendingCount: 3, last7: [] } });
    if (url.includes('orders')) return json({ success: true, data: [], orders: [] });
    return json({ success: true, data: {} });
  });
  if (loggedIn) {
    await page.addInitScript(() => {
      localStorage.setItem('imegamart_admin', JSON.stringify({ id: 1, email: 'owner@immbd.com', name: 'Owner', role: 'admin', expiresAt: Date.now() + 4 * 3600000 }));
    });
  }
  return { ctx, page };
}
async function shot(name, viewport, path, opts = {}, actions) {
  const { ctx, page } = await makePage(viewport, opts);
  await page.goto(BASE + path, { waitUntil: 'networkidle' }).catch(() => {});
  await page.waitForTimeout(1200);
  if (actions) await actions(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: !!opts.fullPage });
  console.log(name, 'overflowX=', overflow, 'url=', page.url());
  await ctx.close();
  return page;
}
const D = { width: 1440, height: 900 }, M = { width: 390, height: 844 };

// Home: tile 1 with image, tile 2 colour; skip-link must be invisible
{
  const { ctx, page } = await makePage(D);
  await page.goto(BASE + '/', { waitUntil: 'networkidle' }).catch(() => {});
  await page.waitForTimeout(1200);
  const skip = await page.evaluate(() => {
    const a = document.querySelector('.skip-link');
    if (!a) return 'missing';
    const r = a.getBoundingClientRect(); const cs = getComputedStyle(a);
    return { w: r.width, h: r.height, clipPath: cs.clipPath, text: a.textContent };
  });
  console.log('skip-link', JSON.stringify(skip));
  await page.screenshot({ path: `${out}/33-home-tile-image-desktop.png` });
  // keyboard focus reveals it
  await page.keyboard.press('Tab');
  await page.waitForTimeout(300);
  const focused = await page.evaluate(() => document.activeElement?.className);
  console.log('after Tab focus:', focused);
  await page.screenshot({ path: `${out}/33-skip-link-focus.png` });
  await ctx.close();
}
// Admin content -> Hero Tiles (upload field + size guide)
await shot('33-hero-tiles-admin-desktop', D, ADMIN + '/content', {}, async (page) => {
  const tab = page.getByText('Hero Tiles', { exact: true }).first();
  if (await tab.count()) { await tab.click(); await page.waitForTimeout(600); }
  console.log('tile upload label count', await page.getByText('Upload tile image — 1200 × 635 px (1.89:1)').count());
  await page.getByText('Tile image (optional) — 1200 × 635 px').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
});
// Short login URL: signed out at ADMIN alone shows login; /login redirects
await shot('33-admin-login-short-url-mobile', M, ADMIN, { loggedIn: false }, async (page) => {
  console.log('login heading', await page.getByRole('heading', { name: 'Admin Login' }).count());
});
await shot('33-admin-login-redirect-mobile', M, ADMIN + '/login', { loggedIn: false });
await browser.close();
console.log('done');
