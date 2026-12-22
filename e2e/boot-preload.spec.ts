import { test, expect } from '@playwright/test';

/**
 * index.html's boot script: it must run without errors, start the public
 * settings request once (the app reuses it) and preload the first hero image.
 * A silent failure here only shows up as a slower page, so it is asserted.
 */

test.beforeEach(async ({ page, request }) => {
  await request.post('/__mock/reset');
  await request.post('/__mock/mode', { data: { mode: 'ok' } });
  await page.addInitScript(() => {
    try { localStorage.setItem('imegamart_cookie_consent', 'declined'); } catch { /* ignore */ }
  });
});

test('the boot script runs, settings are requested once and the hero image is preloaded', async ({ page }) => {
  const errors: string[] = [];
  const settingsRequests: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => { if (/\/api\/settings\.php/.test(r.url())) settingsRequests.push(r.url()); });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 }).or(page.locator('main')).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(errors, 'no page errors (the boot script included)').toEqual([]);
  expect(await page.evaluate(() => typeof (window as unknown as { __imBootSettings?: unknown }).__imBootSettings)).toBe('object');
  expect(settingsRequests, 'the app reuses the boot request').toHaveLength(1);
  await expect(page.locator('link[rel="preload"][as="image"]')).toHaveCount(1);
});

test('other pages run the boot script too but preload no hero', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/shop');
  await page.waitForLoadState('networkidle');
  expect(errors).toEqual([]);
  await expect(page.locator('link[rel="preload"][as="image"]')).toHaveCount(0);
});

test('a page that is still loading is taller than the screen', async ({ page }) => {
  // Google's tag starts with the page and asks at the load event how much of it is on screen.
  // If what stands there until the shop is drawn fits the screen, every visit counts as "scrolled 90%".
  const onScreen = () => page.evaluate(() => window.innerHeight / document.documentElement.scrollHeight);
  const paths = ['/', '/shop', '/product/premium-wireless-earbuds', '/checkout', '/cart', '/track-order'];
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 1000 });

  const app = /\/assets\/index-[^/]*\.js$/;
  await page.route(app, (route) => route.abort());
  for (const path of paths) {
    await page.goto(path);
    expect(await onScreen(), `${path}: before the app runs`).toBeLessThan(0.8);
  }
  await page.unroute(app);

  // The app runs, but the page itself and the footer (chunks named after their component) never arrive.
  await page.route(/\/assets\/[A-Z][^/]*\.js$/, () => { /* no answer */ });
  for (const path of paths) {
    await page.goto(path, { waitUntil: 'commit' });
    await page.locator('#main-content').waitFor({ state: 'attached' });
    expect(await onScreen(), `${path}: while its parts are loading`).toBeLessThan(0.8);
  }
});
