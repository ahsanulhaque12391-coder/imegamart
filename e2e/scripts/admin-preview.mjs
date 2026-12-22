import { chromium } from 'playwright';
import fs from 'node:fs';
const out = '/home/hatch/workspace/immbd-dev/preview';
fs.mkdirSync(out, { recursive: true });
const BASE = 'http://127.0.0.1:4187';
const ADMIN = '/admin-preview';

const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1193/chrome-linux/chrome', args: ['--no-sandbox'] });
async function makePage(viewport) {
  const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600, deviceScaleFactor: viewport.width < 600 ? 2 : 1 });
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type()==='error') console.log('CONSOLE', m.text().slice(0,300)); });
  page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0,300)));
  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.includes('admin-entry')) return json({ match: true, base: ADMIN });
    if (url.includes('settings.php')) return json({ success: true, data: {}, site_branding: null });
    if (url.includes('database.php')) return json({ success: true, data: { repaired: false, added: 0, remaining: 0 } });
    if (url.includes('products')) return json({ success: true, data: [] });
    if (url.includes('categories')) return json({ success: true, data: [] });
    if (url.includes('action=dashboard')) return json({ success: true, data: { orderCount: 12, revenue: 8450, pendingCount: 3, last7: [] } });
    if (url.includes('orders')) return json({ success: true, data: [], orders: [] });
    return json({ success: true, data: {} });
  });
  await page.addInitScript((admin) => {
    localStorage.setItem('imegamart_admin', JSON.stringify({ id: 1, email: 'owner@immbd.com', name: 'Owner', role: 'admin', expiresAt: Date.now() + 86400000 }));
  }, ADMIN);
  return { ctx, page };
}
// discover session key fallback: check both common keys by also setting alternatives
async function shot(name, viewport, path, actions) {
  const { ctx, page } = await makePage(viewport);
  await page.goto(BASE + path, { waitUntil: 'networkidle' }).catch(() => {});
  await page.waitForTimeout(1200);
  if (actions) await actions(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(name, 'overflowX=', overflow, 'url=', page.url());
  await ctx.close();
}
const D = { width: 1440, height: 900 }, M = { width: 390, height: 844 }, S = { width: 320, height: 700 };
await shot('27-admin-desktop', D, ADMIN);
await shot('27-admin-content-desktop', D, ADMIN + '/content');
await shot('27-admin-mobile', M, ADMIN);
await shot('27-admin-content-mobile', M, ADMIN + '/content', async (page) => {
  const tab = page.getByRole('tab', { name: 'Hero Tiles' });
  if (await tab.count()) { await tab.click(); await page.waitForTimeout(500); }
});
await shot('27-admin-mobile-drawer', M, ADMIN, async (page) => {
  const btn = page.getByRole('button', { name: 'Open menu' }).first();
  if (await btn.count()) { await btn.click(); await page.waitForTimeout(500); }
});
await shot('27-admin-320', S, ADMIN + '/content');
await shot('27-admin-login-mobile', M, ADMIN + '/login');
await browser.close();
