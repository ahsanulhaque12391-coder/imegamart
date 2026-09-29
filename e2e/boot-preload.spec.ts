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
