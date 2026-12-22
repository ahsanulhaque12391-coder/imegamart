import type { Page } from '@playwright/test';

/** The checkout form as a customer fills it in, shared by every spec that places an order. */

/** One order button is on screen at a time: inside the form on a wide screen, in the bottom bar on a phone. */
export const orderButton = (page: Page) =>
  page.locator('#checkout-form button[type="submit"], button[form="checkout-form"]').filter({ visible: true });

/** The delivery areas, by the name on their card. */
export type Area = 'Dhaka city' | 'Dhaka sub-area' | 'Outside Dhaka';
export const areaCard = (page: Page, area: Area) => page.getByRole('radio', { name: new RegExp(`^${area}`) });

/** The district decides the areas on offer; inside Dhaka the customer still picks one. */
export async function chooseDistrict(page: Page, district: string, area?: Area) {
  await page.getByLabel('City / District', { exact: true }).selectOption({ label: district });
  if (area) await areaCard(page, area).check();
}

export async function fillContact(page: Page, phone = '01715839274') {
  await page.getByLabel('Mobile number', { exact: true }).fill(phone);
  await page.getByLabel('First name', { exact: true }).fill('টেস্ট');
  await page.getByLabel('Last name', { exact: true }).fill('গ্রাহক');
}

/** Everything a cash-on-delivery order to Dhaka city needs. */
export async function fillDelivery(page: Page, { phone, address = 'বাসা ১২, রোড ৩, ধানমন্ডি' }: { phone?: string; address?: string } = {}) {
  await fillContact(page, phone);
  await page.getByLabel('Address', { exact: true }).fill(address);
  await chooseDistrict(page, 'Dhaka', 'Dhaka city');
}
