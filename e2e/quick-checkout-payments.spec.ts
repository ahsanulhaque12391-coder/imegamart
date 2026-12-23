import { test, expect, type Page, type Locator } from '@playwright/test';
import { chosenRate, fillDelivery, openSummary, orderButton, writeCity } from './checkout';

/**
 * Buy Now payment selection against the mock API — no real payments. Fixtures:
 * bKash, Rocket and upay are on with numbers, Nagad is switched off, so every
 * card state is exercised.
 *
 * Buy Now used to be a bottom sheet. It is now /checkout?mode=buynow, so these
 * cover the route: the sheet-lifecycle tests it replaced (close/reopen, scroll
 * restore, body pinning) guarded behaviour that no longer exists, and a reload
 * test stands in for them — a stronger guarantee than reopening a dialog.
 */

async function openBuyNow(page: Page, slug = 'led-desk-lamp') {
  await page.goto(`/product/${slug}`);
  await page.getByRole('button', { name: 'Buy Now', exact: true }).click();
  await expect(page).toHaveURL(/\/checkout\?mode=buynow/);
  const form = page.locator('#checkout-form');
  await expect(form).toBeVisible();
  return form;
}

const radio = (scope: Page | Locator, id: string) => scope.locator(`input[name="co-payment"][value="${id}"]`);
const purchases = (page: Page) => page.evaluate(() =>
  ((window as unknown as { dataLayer?: { event?: string }[] }).dataLayer || []).filter((e) => e?.event === 'purchase').length);

test.beforeEach(async ({ page, request }) => {
  await request.post('/__mock/reset');
  await request.post('/__mock/mode', { data: { mode: 'ok' } });
  await page.addInitScript(() => {
    try { localStorage.setItem('imegamart_cookie_consent', 'declined'); } catch { /* ignore */ }
  });
});

test('Buy Now opens its own checkout route with only the chosen product', async ({ page }) => {
  await openBuyNow(page);
  // One line, not the cart: the cart was never touched on the way here.
  await openSummary(page);
  await expect(page.locator('aside li')).toHaveCount(1);
});

test('all four wallets are shown with their logos; the whole card selects; unavailable cannot be chosen', async ({ page, isMobile }) => {
  const form = await openBuyNow(page);
  for (const label of ['bKash', 'Nagad', 'Rocket', 'upay']) {
    const logo = form.getByRole('img', { name: `${label} logo` });
    await expect(logo).toBeVisible();
  }
  await expect(radio(form, 'cod')).toBeChecked();
  await expect(radio(form, 'nagad')).toBeDisabled();
  await expect(form.locator('#co-payment-nagad-desc')).toHaveText('Not available right now');
  for (const id of ['bkash', 'rocket', 'upay']) await expect(radio(form, id)).toBeEnabled();

  // Tapping anywhere on the card selects it — including the logo.
  await form.getByRole('img', { name: 'upay logo' }).click();
  await expect(radio(form, 'upay')).toBeChecked();
  await expect(form.getByText('01800000000')).toBeVisible();
  // Opens under its row, and the button stays the same.
  await expect(form.getByText('Send the money from your upay app', { exact: false })).toBeVisible();
  await expect(orderButton(page)).toHaveText('Complete order');
  // Without a city the delivery is not certain, and money sent for a total that changes later comes up short.
  await expect(form.getByText('Send (incl. charge)')).toHaveCount(0);
  await writeCity(page, 'Sylhet');
  await expect(form.getByText('Send (incl. charge)').locator('..')).toContainText('৳1,280');
  await writeCity(page, 'Kalibari');
  await expect(form.getByText('Send (incl. charge)')).toHaveCount(0);

  // An unavailable card cannot steal the selection.
  await form.getByText('Nagad', { exact: true }).click({ force: true });
  await expect(radio(form, 'upay')).toBeChecked();

  if (!isMobile) {
    // Keyboard order follows the DOM (methods in use first, Nagad last). The
    // guarantee under test is that the unavailable card is skipped, not where
    // the group wraps.
    await radio(form, 'bkash').check();
    await expect(radio(form, 'bkash')).toBeChecked();
    await expect(form.getByText('01000000000')).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await expect(radio(form, 'rocket')).toBeChecked(); // Nagad skipped
    await expect(radio(form, 'nagad')).not.toBeChecked();
  }
});

test('switching methods keeps every field; wallet evidence is checked inline; one upay order, not marked paid', async ({ page, request }) => {
  const form = await openBuyNow(page);
  await fillDelivery(page);
  await radio(form, 'upay').check();
  await form.locator('#co-payment-phone').fill('01812345678');

  await radio(form, 'rocket').check();
  await expect(form.getByText('01900000000')).toBeVisible();
  await radio(form, 'cod').check();
  await expect(form.locator('#co-payment-phone')).toHaveCount(0);
  await radio(form, 'upay').check();
  await expect(form.locator('#co-payment-phone')).toHaveValue('01812345678');
  await expect(page.getByLabel('First name (optional)', { exact: true })).toHaveValue('টেস্ট');

  const action = orderButton(page);
  await action.click();
  await expect(form.locator('#co-payment-txn')).toBeFocused();
  expect(await (await request.get('/__mock/orders')).json()).toHaveLength(0);

  await form.locator('#co-payment-txn').fill('9fd8a1bc72');
  await action.dblclick();
  await expect(page).toHaveURL(/order-confirmed/);
  const orders = await (await request.get('/__mock/orders')).json();
  expect(orders).toHaveLength(1);
  expect(orders[0]).toMatchObject({
    payment: 'upay', paymentPhone: '01812345678', paymentTxnId: '9FD8A1BC72',
    total: 1150 + 70, status: 'pending', deliveryZone: 'inside_dhaka',
  });
  // Purchase is sent by the server when the shop confirms the order, never by the browser.
  expect(await purchases(page)).toBe(0);
  expect(await page.evaluate(() => ((window as unknown as { dataLayer?: { event?: string }[] }).dataLayer || []).filter((e) => e?.event === 'order_placed').length)).toBe(1);
});

test('a reload keeps the city and what was typed', async ({ page }) => {
  await openBuyNow(page);
  await fillDelivery(page);
  await writeCity(page, 'Savar');

  // The route survives a reload — the whole point of not being a modal.
  await page.reload();
  await expect(page).toHaveURL(/\/checkout\?mode=buynow/);
  await expect(page.getByLabel('First name (optional)', { exact: true })).toHaveValue('টেস্ট');
  await expect(page.getByLabel('Full address with thana', { exact: true })).toHaveValue('বাসা ১২, রোড ৩, ধানমন্ডি');
  await expect(page.getByLabel('City', { exact: true })).toHaveValue('Savar');
  await expect(chosenRate(page)).toContainText('Dhaka sub-area');
  await openSummary(page);
  await expect(page.locator('aside li')).toHaveCount(1);
});

test('layout: no sideways scroll, 16px inputs, a reachable 44px+ action', async ({ page }) => {
  const form = await openBuyNow(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  // Nothing that can scroll sideways should need to.
  expect(await form.evaluate((d) => [d, ...d.querySelectorAll('*')].filter((el) => el.scrollWidth > el.clientWidth + 1
    && ['auto', 'scroll'].includes(getComputedStyle(el).overflowX)).map((el) => el.className))).toEqual([]);
  const sizes = await form.locator('input:not([type=radio]):not([type=checkbox]):not([tabindex="-1"]), select, textarea')
    .evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).fontSize)));
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(16);
  const action = orderButton(page);
  await action.scrollIntoViewIfNeeded();
  await expect(action).toBeInViewport();
  expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});
