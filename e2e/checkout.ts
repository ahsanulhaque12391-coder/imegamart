import { expect, type Page } from '@playwright/test';

/** The checkout form as a customer fills it in, shared by every spec that places an order. */

export const orderButton = (page: Page) => page.locator('#checkout-form button[type="submit"]');

/** The two rows under "Shipping method". */
export const shippingRates = (page: Page) => page.getByRole('radiogroup', { name: 'Shipping method' });
export const chosenRate = (page: Page) => shippingRates(page).locator('label').filter({ has: page.locator('input:checked') });

/** Beside the form on a wide screen; on a phone the bar on top opens it. */
export async function openSummary(page: Page) {
  const summary = page.getByRole('complementary', { name: 'Order summary' });
  await expect(summary).toBeVisible();
  const bar = summary.getByRole('button', { name: /^Order summary/ });
  if (await bar.count() && await bar.getAttribute('aria-expanded') === 'false') await bar.click();
  return summary;
}

/** One line of the open order summary, by its label. */
export const summaryLine = (page: Page, label: string) =>
  page.locator('aside dl > div').filter({ has: page.getByText(label, { exact: true }) }).locator('dd');

export async function writeCity(page: Page, city: string) {
  const field = page.getByLabel('City', { exact: true });
  await field.fill(city);
  await field.blur();
}

/** The number goes into the contact field; the phone field takes it over. */
export async function fillContact(page: Page, phone = '01715839274') {
  await page.getByLabel('Email or mobile phone number', { exact: true }).fill(phone);
  await page.getByLabel('First name (optional)', { exact: true }).fill('টেস্ট');
  await page.getByLabel('Last name', { exact: true }).fill('গ্রাহক');
}

/** Everything a cash-on-delivery order needs. */
export async function fillDelivery(page: Page, { phone, address = 'বাসা ১২, রোড ৩, ধানমন্ডি', city = 'Dhaka' }: { phone?: string; address?: string; city?: string } = {}) {
  await fillContact(page, phone);
  await page.getByLabel('Address', { exact: true }).fill(address);
  await writeCity(page, city);
}
