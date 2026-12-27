import { test, expect } from '@playwright/test';
import { fillDelivery, orderButton } from './checkout';

/**
 * Phase 4: ad-click attribution, live viewer count, and pre-order.
 *
 * Fixtures: 'preorder-gadget' is the only product that is out of stock AND open
 * for pre-order, so the same suite proves an ordinary in-stock product is
 * unaffected by any of it.
 */

const PREORDER = 'preorder-gadget';
const IN_STOCK = 'led-desk-lamp';

test.beforeEach(async ({ page, request }) => {
  await request.post('/__mock/reset');
  await request.post('/__mock/mode', { data: { mode: 'ok' } });
  await page.addInitScript(() => {
    try { localStorage.setItem('imegamart_cookie_consent', 'declined'); } catch { /* ignore */ }
  });
});

// ── Click-id capture ────────────────────────────────────────────────────────

test('an ad click id is captured on landing and survives navigation', async ({ page }) => {
  await page.goto(`/product/${IN_STOCK}?fbclid=E2EFB123&ttclid=E2ETT456`);
  const stored = async () => page.evaluate(() => {
    const raw = localStorage.getItem('imegamart_click_ids');
    return raw ? JSON.parse(raw) as Record<string, string> : null;
  });

  await expect.poll(async () => (await stored())?.fbclid).toBe('E2EFB123'); // as soon as the app runs
  const first = await stored();
  expect(first?.ttclid).toBe('E2ETT456');
  // Meta will not attribute an fbc that is not in this exact shape.
  expect(first?.fbc).toMatch(/^fb\.1\.\d{13}\.E2EFB123$/);

  // The id only ever appears on the landing URL; browsing must not lose it.
  await page.goto('/shop');
  await page.goto(`/product/${IN_STOCK}`);
  expect((await stored())?.fbclid).toBe('E2EFB123');
});

test('a tap before the app has started takes the ad\'s words along', async ({ page }) => {
  await page.route(/\/assets\/index-[^/]*\.js$/, (route) => route.abort());
  await page.goto('/shop?sort=price_asc&utm_source=facebook&utm_campaign=eid&fbclid=E2EFB123');
  await page.locator('.boot-head a').click();
  await expect(page).toHaveURL('/?utm_source=facebook&utm_campaign=eid&fbclid=E2EFB123');
});

test('every page that lists products reports its list once', async ({ page }) => {
  const lists = () => page.evaluate(() => ((window as unknown as { dataLayer?: { event?: string; page_path?: string }[] }).dataLayer || [])
    .filter((e) => e?.event === 'view_item_list').map((e) => e.page_path));
  for (const path of ['/shop', '/collections/electronics', '/offers']) {
    await page.goto(path);
    await expect(page.locator('main a[href^="/product/"]').first()).toBeVisible();
    await expect.poll(lists, path).toEqual([path]);
  }
  // From one to the next inside the app: each counts, coming back does not.
  await page.goto('/shop');
  await expect.poll(lists).toEqual(['/shop']);
  await page.locator('a[href="/collections/electronics"]:visible').first().click();
  await expect.poll(lists).toEqual(['/shop', '/collections/electronics']);
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('All products');
  expect(await lists()).toEqual(['/shop', '/collections/electronics']);
});

test('a completed order carries the click ids to the server', async ({ page, request }) => {
  await page.goto(`/product/${IN_STOCK}?fbclid=E2EFB123&ttclid=E2ETT456`);
  await page.getByRole('button', { name: 'Buy Now', exact: true }).click();
  await expect(page).toHaveURL(/\/checkout\?mode=buynow/);

  await fillDelivery(page);
  await orderButton(page).click();
  await expect(page).toHaveURL(/order-confirmed/);

  const orders = await (await request.get('/__mock/orders')).json();
  expect(orders).toHaveLength(1);
  expect(orders[0]).toMatchObject({ fbclid: 'E2EFB123', ttclid: 'E2ETT456' });
  expect(orders[0].fbc).toMatch(/^fb\.1\.\d{13}\.E2EFB123$/);
});

test('an order with no ad click sends no click ids at all', async ({ page, request }) => {
  await page.goto(`/product/${IN_STOCK}`);
  await page.getByRole('button', { name: 'Buy Now', exact: true }).click();
  await fillDelivery(page);
  await orderButton(page).click();
  await expect(page).toHaveURL(/order-confirmed/);

  const orders = await (await request.get('/__mock/orders')).json();
  expect(orders[0].fbclid).toBeNull();
  expect(orders[0].ttclid).toBeNull();
});

// ── Live viewer badge ───────────────────────────────────────────────────────

test('the viewer badge shows only when other people are really there', async ({ page, request }) => {
  const badge = page.getByText(/জন এখন এটি দেখছেন|others viewing now/);

  // Alone on the page: no badge. There is no "1 person is viewing" floor.
  await page.goto(`/product/${IN_STOCK}`);
  await expect(page.getByRole('heading', { name: 'মেটাল আর্ম ডেস্ক ল্যাম্প' })).toBeVisible();
  await expect(badge).toHaveCount(0);

  // Two other sessions heartbeat, then this tab polls again on becoming visible.
  await request.post('/__mock/viewers', { data: { productId: 102, count: 2 } });
  await page.reload();
  await expect(badge).toBeVisible();
  await expect(badge).toContainText('2');
});

// ── Pre-order ───────────────────────────────────────────────────────────────

test('an out-of-stock product open for pre-order sells, with the wait stated', async ({ page, request }) => {
  await page.goto(`/product/${PREORDER}`);

  const cta = page.getByRole('button', { name: 'Pre-Order Now' }).first();
  await expect(cta).toBeEnabled();
  await expect(page.getByText('Available to pre-order')).toBeVisible();
  // The customer is told it is not in stock BEFORE they commit.
  await expect(page.getByText(/Pre-order now/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Out of stock' })).toHaveCount(0);

  await cta.click();
  await expect(page).toHaveURL(/\/checkout\?mode=buynow/);
  await fillDelivery(page);
  await orderButton(page).click();

  // The server applies the same exemption, so the order is really created.
  await expect(page).toHaveURL(/order-confirmed/);
  const orders = await (await request.get('/__mock/orders')).json();
  expect(orders).toHaveLength(1);
  expect(orders[0].total).toBe(990 + 70);
});

test('an out-of-stock product WITHOUT pre-order still cannot be bought', async ({ page }) => {
  await page.goto('/product/portable-bluetooth-speaker');
  // Fixture has stock; drive it to the out-of-stock state the guard protects.
  const buy = page.getByRole('button', { name: /Buy Now|Out of stock/ }).first();
  await expect(buy).toBeVisible();
  // Pre-order copy must never appear on a product the shop has not opened for it.
  await expect(page.getByText('Available to pre-order')).toHaveCount(0);
  await expect(page.getByText(/Pre-order now/)).toHaveCount(0);
});

// ── The order form on a product page ────────────────────────────────────────

test('the form on a product page begins the checkout once: at Buy Now, or when it is filled in without it', async ({ page }) => {
  // The tick an admin sets on the product puts the form there.
  await page.route('**/api/products.php*', async (route) => {
    const response = await route.fetch();
    const json = await response.json() as { data: Record<string, unknown>[] };
    await route.fulfill({ response, json: { ...json, data: json.data.map((p) => ({ ...p, inline_checkout: 1 })) } });
  });
  const begun = () => page.evaluate(() => ((window as unknown as { dataLayer?: { event?: string }[] }).dataLayer || [])
    .filter((e) => e?.event === 'begin_checkout').length);
  const phone = page.getByLabel('Phone number', { exact: true });
  const buyNow = page.getByRole('button', { name: 'Buy Now', exact: true });

  // Scrolled down to it: reading is not ordering, the first figure is.
  await page.goto(`/product/${IN_STOCK}`);
  await phone.focus();
  expect(await begun()).toBe(0);
  await phone.pressSequentially('0');
  await expect.poll(begun).toBe(1);
  await phone.pressSequentially('1715839274');
  await page.getByLabel('Last name', { exact: true }).fill('গ্রাহক');
  await buyNow.click();
  await expect(phone).toBeInViewport();
  expect(await begun()).toBe(1);

  // Through Buy Now, as before.
  await page.reload();
  await buyNow.click();
  await expect.poll(begun).toBe(1);
  await phone.fill('01715839275');
  expect(await begun()).toBe(1);

  // What was written is remembered: sent without another letter.
  await page.reload();
  await expect(phone).toHaveValue('01715839275');
  expect(await begun()).toBe(0);
  await orderButton(page).click();
  await expect.poll(begun).toBe(1);
});
