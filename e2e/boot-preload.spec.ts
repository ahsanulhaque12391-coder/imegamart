import { test, expect } from '@playwright/test';

/**
 * index.html: a page's first screen, and the script that starts the app once that has been
 * painted. A silent failure here only shows up as a slower page, so it is asserted.
 */

test.beforeEach(async ({ page, request }) => {
  await request.post('/__mock/reset');
  await request.post('/__mock/mode', { data: { mode: 'ok' } });
  await page.addInitScript(() => {
    try { localStorage.setItem('imegamart_cookie_consent', 'declined'); } catch { /* ignore */ }
  });
});

test('the app starts by itself and reuses what the page has asked for already', async ({ page }) => {
  const errors: string[] = [];
  const asked: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => { const m = /\/api\/(settings|products|categories)\.php$/.exec(r.url()); if (m) asked.push(m[1]); });
  await page.goto('/');
  await expect(page.locator('#main-content')).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(errors, 'no page errors').toEqual([]);
  expect(asked.sort(), 'each is requested once').toEqual(['categories', 'products', 'settings']);
});

test('nothing of the app is asked for before the first screen has been painted', async ({ request }) => {
  const html = await (await request.get('/')).text();
  expect(html).toMatch(/"\/assets\/index-[^"]+\.js"/); // named in the script at the end
  expect(html).not.toMatch(/<script[^>]* src=|rel="?(modulepreload|preload|stylesheet)/);
});

test('the taka sign is there from the first drawing', async ({ page }) => {
  // Neither web font has one, and looking for it among the phone's own fonts costs more than the rest of the page.
  await page.route('**/assets/**', (route) => route.abort());
  await page.goto('/');
  const taka = () => page.evaluate(() => [...document.fonts].filter((f) => f.family === 'Taka').map((f) => `${f.weight} ${f.status}`));
  expect(await taka()).toEqual(['400 500 loaded', '600 900 loaded']);
  await page.unroute('**/assets/**');
  await page.goto('/product/premium-wireless-earbuds');
  await expect(page.locator('#main-content')).toBeVisible();
  for (const text of ['h1', 'main p']) expect(await page.locator(text).first().evaluate((el) => getComputedStyle(el).fontFamily)).toContain('Taka');
});

test('a page that is still loading is taller than the screen', async ({ page }) => {
  // Google's tag starts with the page and asks at the load event how much of it is on screen.
  // If what stands there until the shop is drawn fits the screen, every visit counts as "scrolled 90%".
  test.setTimeout(40_000);
  const onScreen = () => page.evaluate(() => window.innerHeight / document.documentElement.scrollHeight);
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 1000 });

  const app = /\/assets\/index-[^/]*\.js$/;
  await page.route(app, (route) => route.abort());
  for (const path of ['/', '/shop', '/product/premium-wireless-earbuds', '/checkout', '/cart', '/track-order']) {
    await page.goto(path);
    expect(await onScreen(), `${path}: before the app runs`).toBeLessThan(0.8);
  }
  await page.unroute(app);

  // The app runs, but the page itself (a file named after it) and what the pages share, the footer
  // too (`shop`), never arrive: it waits four seconds for them, then draws what it has.
  await page.route(/\/assets\/(?:[A-Z]|shop-)[^/]*\.js$/, () => { /* no answer */ });
  for (const path of ['/', '/product/premium-wireless-earbuds', '/checkout']) {
    await page.goto(path, { waitUntil: 'commit' });
    await page.locator('#main-content').waitFor({ state: 'attached' });
    expect(await onScreen(), `${path}: while its parts are loading`).toBeLessThan(0.8);
  }
});
