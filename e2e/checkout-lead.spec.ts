import { test, expect, type Page, type Request } from '@playwright/test';

/**
 * Automatic checkout-draft capture in the real UI, against the mock API. There
 * is no checkbox in any checkout; a minimal draft is saved after the fields are
 * completed (not per keystroke), details that turn invalid are forgotten, and
 * a failing draft save never affects the order.
 */

const OLD_LABEL = /অর্ডার শেষ করতে সাহায্য চাই|Help me finish my order/;
const OLD_HINT = /টিক দিলে আপনার নাম|If ticked, your name/;
const MOCK_REF = 'CA' + '1'.repeat(24);

test.beforeEach(async ({ page, request }) => {
  await request.post('/__mock/reset');
  await request.post('/__mock/mode', { data: { mode: 'ok' } });
  await page.addInitScript(() => {
    try { localStorage.setItem('imegamart_cookie_consent', 'declined'); } catch { /* ignore */ }
  });
});

function draftRequests(page: Page): Request[] {
  const seen: Request[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/checkout-draft.php')) seen.push(r); });
  return seen;
}
const bodyOf = (r: Request) => r.postDataJSON() as Record<string, unknown>;

async function toCheckout(page: Page) {
  await page.goto('/product/led-desk-lamp');
  await page.getByRole('button', { name: 'কার্টে যোগ করুন', exact: true }).click();
  await expect(page.getByText('কার্টে যোগ হয়েছে').first()).toBeVisible();
  await page.goto('/checkout');
}

async function fillContact(page: Page, scope: Page | ReturnType<Page['getByRole']> = page) {
  await scope.getByLabel('পূর্ণ নাম', { exact: true }).fill('টেস্ট গ্রাহক');
  await scope.getByLabel('মোবাইল নম্বর', { exact: true }).fill('01712845630');
  // District first: it is what scopes the thana list, and the thana field
  // stays disabled until it is answered.
  await scope.getByLabel('জেলা', { exact: true }).selectOption('ঢাকা');
  const areaInput = scope.getByLabel('থানা / এলাকা', { exact: true });
  await areaInput.click();
  await areaInput.fill('dhanmondi');
  await scope.getByRole('option', { name: /^ধানমন্ডি ·/ }).first().click();
  await scope.getByLabel('সম্পূর্ণ ঠিকানা', { exact: true }).fill('বাসা ১২, রোড ৩, ধানমন্ডি');
  await scope.getByLabel('সম্পূর্ণ ঠিকানা', { exact: true }).blur();
}

test('no checkbox; one debounced minimal draft is saved automatically and the order carries its reference', async ({ page }) => {
  const seen = draftRequests(page);
  await toCheckout(page);
  await expect(page.getByText(OLD_LABEL)).toHaveCount(0);
  await expect(page.getByText(OLD_HINT)).toHaveCount(0);
  await expect(page.locator('input[type=checkbox]')).toHaveCount(0);
  await fillContact(page);
  await expect.poll(() => seen.length, { timeout: 5000 }).toBe(1);
  await page.waitForTimeout(1500);
  expect(seen).toHaveLength(1);
  const body = bodyOf(seen[0]);
  expect(Object.keys(body).sort()).toEqual(['action', 'clientSeq', 'items', 'mode', 'name', 'phone', 'source']);
  expect(body).toMatchObject({ action: 'save', mode: 'automatic', phone: '01712845630', source: 'cart' });
  expect(body).not.toHaveProperty('consent');
  expect(JSON.stringify(body)).not.toContain('ধানমন্ডি');

  const orderRequest = page.waitForRequest((r) => r.url().includes('/api/orders.php') && r.method() === 'POST');
  await page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).first().click();
  expect((await orderRequest).postDataJSON()).toMatchObject({ checkoutAttemptRef: MOCK_REF });
  await expect(page).toHaveURL(/order-confirmed/);
  await page.waitForTimeout(1000);
  expect(seen.filter((r) => bodyOf(r).action === 'discard')).toHaveLength(0);
});

test('partial input sends nothing, and nothing is sent per keystroke', async ({ page }) => {
  const seen = draftRequests(page);
  await toCheckout(page);
  const name = page.getByLabel('পূর্ণ নাম', { exact: true });
  await name.pressSequentially('টেস্ট গ্রাহক', { delay: 30 });
  await page.getByLabel('মোবাইল নম্বর', { exact: true }).pressSequentially('01712', { delay: 30 });
  await page.getByLabel('মোবাইল নম্বর', { exact: true }).blur();
  await page.waitForTimeout(1500);
  expect(seen).toHaveLength(0);
});

test('replacing the number with an invalid one tells the server to forget the details', async ({ page }) => {
  const seen = draftRequests(page);
  await toCheckout(page);
  await fillContact(page);
  await expect.poll(() => seen.length, { timeout: 5000 }).toBe(1);
  const phone = page.getByLabel('মোবাইল নম্বর', { exact: true });
  await phone.fill('0171');
  await phone.blur();
  await expect.poll(() => seen.length, { timeout: 5000 }).toBe(2);
  const cleared = bodyOf(seen[1]);
  expect(cleared).toMatchObject({ action: 'clear_contact' });
  expect(cleared).not.toHaveProperty('phone');
  expect(cleared).not.toHaveProperty('name');
});

test('a failing draft save never affects the order', async ({ page }) => {
  await page.route('**/api/checkout-draft.php', (route) => route.fulfill({ status: 500, body: 'down' }));
  await toCheckout(page);
  await fillContact(page);
  await page.waitForTimeout(1200);
  const orderRequest = page.waitForRequest((r) => r.url().includes('/api/orders.php') && r.method() === 'POST');
  await page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).first().click();
  expect((await orderRequest).postDataJSON()).not.toHaveProperty('checkoutAttemptRef');
  await expect(page).toHaveURL(/order-confirmed/);
});

test('Buy Now has no checkbox either and saves as buy_now', async ({ page }) => {
  const seen = draftRequests(page);
  await page.goto('/product/led-desk-lamp');
  await page.getByRole('button', { name: 'এখনই কিনুন', exact: true }).click();
  // Buy Now is its own route now, so the draft source has to survive a real
  // navigation rather than living inside a dialog.
  await expect(page).toHaveURL(/\/checkout\?mode=buynow/);
  await expect(page.getByText(OLD_LABEL)).toHaveCount(0);
  await expect(page.locator('#checkout-form input[type=checkbox]')).toHaveCount(0);
  await fillContact(page);
  await expect.poll(() => seen.length, { timeout: 5000 }).toBe(1);
  expect(bodyOf(seen[0])).toMatchObject({ action: 'save', mode: 'automatic', source: 'buy_now' });
});
