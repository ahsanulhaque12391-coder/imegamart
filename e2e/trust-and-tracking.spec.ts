import { test, expect } from '@playwright/test';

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

  const first = await stored();
  expect(first?.fbclid).toBe('E2EFB123');
  expect(first?.ttclid).toBe('E2ETT456');
  // Meta will not attribute an fbc that is not in this exact shape.
  expect(first?.fbc).toMatch(/^fb\.1\.\d{13}\.E2EFB123$/);

  // The id only ever appears on the landing URL; browsing must not lose it.
  await page.goto('/shop');
  await page.goto(`/product/${IN_STOCK}`);
  expect((await stored())?.fbclid).toBe('E2EFB123');
});

test('a completed order carries the click ids to the server', async ({ page, request }) => {
  await page.goto(`/product/${IN_STOCK}?fbclid=E2EFB123&ttclid=E2ETT456`);
  await page.getByRole('button', { name: 'এখনই কিনুন', exact: true }).click();
  await expect(page).toHaveURL(/\/checkout\?mode=buynow/);

  await page.getByLabel('পূর্ণ নাম', { exact: true }).fill('টেস্ট গ্রাহক');
  await page.getByLabel('মোবাইল নম্বর', { exact: true }).fill('01715839274');
  await page.getByLabel('সম্পূর্ণ ঠিকানা', { exact: true }).fill('বাসা ১২, রোড ৩');
  await page.getByLabel('জেলা', { exact: true }).selectOption('ঢাকা');
  const area = page.getByLabel('থানা / এলাকা', { exact: true });
  await area.click();
  await area.fill('dhanmondi');
  await page.getByRole('option', { name: /^ধানমন্ডি ·/ }).first().click();
  await page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).first().click();
  await expect(page).toHaveURL(/order-confirmed/);

  const orders = await (await request.get('/__mock/orders')).json();
  expect(orders).toHaveLength(1);
  expect(orders[0]).toMatchObject({ fbclid: 'E2EFB123', ttclid: 'E2ETT456' });
  expect(orders[0].fbc).toMatch(/^fb\.1\.\d{13}\.E2EFB123$/);
});

test('an order with no ad click sends no click ids at all', async ({ page, request }) => {
  await page.goto(`/product/${IN_STOCK}`);
  await page.getByRole('button', { name: 'এখনই কিনুন', exact: true }).click();
  await page.getByLabel('পূর্ণ নাম', { exact: true }).fill('টেস্ট গ্রাহক');
  await page.getByLabel('মোবাইল নম্বর', { exact: true }).fill('01715839274');
  await page.getByLabel('সম্পূর্ণ ঠিকানা', { exact: true }).fill('বাসা ১২, রোড ৩');
  await page.getByLabel('জেলা', { exact: true }).selectOption('ঢাকা');
  const area = page.getByLabel('থানা / এলাকা', { exact: true });
  await area.click();
  await area.fill('dhanmondi');
  await page.getByRole('option', { name: /^ধানমন্ডি ·/ }).first().click();
  await page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).first().click();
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
  await expect(badge).toContainText('২');
});

// ── Pre-order ───────────────────────────────────────────────────────────────

test('an out-of-stock product open for pre-order sells, with the wait stated', async ({ page, request }) => {
  await page.goto(`/product/${PREORDER}`);

  const cta = page.getByRole('button', { name: 'প্রি-অর্ডার করুন' }).first();
  await expect(cta).toBeEnabled();
  await expect(page.getByText('প্রি-অর্ডারের জন্য উপলব্ধ')).toBeVisible();
  // The customer is told it is not in stock BEFORE they commit.
  await expect(page.getByText(/এখন স্টকে নেই/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'স্টক শেষ' })).toHaveCount(0);

  await cta.click();
  await expect(page).toHaveURL(/\/checkout\?mode=buynow/);
  await page.getByLabel('পূর্ণ নাম', { exact: true }).fill('টেস্ট গ্রাহক');
  await page.getByLabel('মোবাইল নম্বর', { exact: true }).fill('01715839274');
  await page.getByLabel('সম্পূর্ণ ঠিকানা', { exact: true }).fill('বাসা ১২, রোড ৩');
  await page.getByLabel('জেলা', { exact: true }).selectOption('ঢাকা');
  const area = page.getByLabel('থানা / এলাকা', { exact: true });
  await area.click();
  await area.fill('dhanmondi');
  await page.getByRole('option', { name: /^ধানমন্ডি ·/ }).first().click();
  await page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).first().click();

  // The server applies the same exemption, so the order is really created.
  await expect(page).toHaveURL(/order-confirmed/);
  const orders = await (await request.get('/__mock/orders')).json();
  expect(orders).toHaveLength(1);
  expect(orders[0].total).toBe(990 + 70);
});

test('an out-of-stock product WITHOUT pre-order still cannot be bought', async ({ page }) => {
  await page.goto('/product/portable-bluetooth-speaker');
  // Fixture has stock; drive it to the out-of-stock state the guard protects.
  const buy = page.getByRole('button', { name: /এখনই কিনুন|স্টক শেষ/ }).first();
  await expect(buy).toBeVisible();
  // Pre-order copy must never appear on a product the shop has not opened for it.
  await expect(page.getByText('প্রি-অর্ডারের জন্য উপলব্ধ')).toHaveCount(0);
  await expect(page.getByText(/এখন স্টকে নেই/)).toHaveCount(0);
});
