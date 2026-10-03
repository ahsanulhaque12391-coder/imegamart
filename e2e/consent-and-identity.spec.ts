import { test, expect, type Page } from '@playwright/test';

/**
 * Two things that were quietly costing the shop its ad attribution.
 *
 * 1. Nothing was measured until someone pressed the cookie button. Most
 *    visitors never press it, so fbq/ttq were never created and every event
 *    from those visitors went nowhere.
 * 2. The advertising cookies were written with document.cookie, which WebKit
 *    caps at seven days. A 90-day click id lasted one week on an iPhone.
 *
 * These run on every project, including webkit-iphone, which is the browser
 * the second one is about.
 */

/** No real tracking vendor is contacted; the scripts are inert shells. */
async function blockVendors(page: Page) {
  await page.route(/googletagmanager\.com|connect\.facebook\.net|analytics\.tiktok\.com|google-analytics\.com/, (r) => r.abort());
}

const consentState = (page: Page) =>
  page.evaluate(() => {
    const dl = (window as unknown as { dataLayer?: Record<string, unknown>[] }).dataLayer || [];
    const last = [...dl].reverse().find((e) => e && e.event === 'consent');
    return (last?.consent ?? null) as Record<string, string> | null;
  });

const hasScript = (page: Page, id: string) => page.locator(`#${id}`).count().then((n) => n > 0);

/**
 * Tracking ids, stubbed PER TEST.
 *
 * Deliberately not a switch on the mock server: the Playwright config reuses
 * an existing server, so a flag set there outlives the run that set it and
 * silently turns pixels on for every other spec — which is exactly what
 * happened, and it hung every test that waits for networkidle.
 */
async function withTrackingIds(page: Page) {
  await page.route('**/api/tracking-config.php', (r) =>
    r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        fbPixelId: '000000000000000', fbPixelEnabled: true,
        gtmId: 'GTM-MOCK000', gtmEnabled: true,
        ga4Id: 'G-MOCK00000', ga4Enabled: true,
        tiktokPixelId: 'CMOCKTIKTOK0000', tiktokPixelEnabled: true,
      }),
    }));
}

test.beforeEach(async ({ page, request }) => {
  await request.post('/__mock/reset');
  await withTrackingIds(page);
  await blockVendors(page);
});

test('a visitor who never answers the banner is still measured, without third-party pixels', async ({ page }) => {
  await page.goto('/');
  // The banner is up, so no decision has been made.
  await expect(page.getByText(/কুকি/).first()).toBeVisible();

  // Google gets loaded and TOLD the answer is no — that is what Consent Mode
  // is for. Silence would simply lose the visit.
  await expect.poll(() => hasScript(page, 'gtm-script')).toBe(true);
  await expect.poll(() => hasScript(page, 'ga4-script')).toBe(true);
  expect(await consentState(page)).toMatchObject({
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied',
    security_storage: 'granted',
  });

  // Meta and TikTok have no cookieless mode, so their pixels wait.
  expect(await hasScript(page, 'fb-pixel-script')).toBe(false);
  expect(await hasScript(page, 'tt-pixel-script')).toBe(false);
});

test('accepting upgrades consent and loads the pixels that were held back', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'সম্মতি দিন' }).click();

  await expect.poll(() => hasScript(page, 'fb-pixel-script')).toBe(true);
  await expect.poll(() => hasScript(page, 'tt-pixel-script')).toBe(true);
  expect(await consentState(page)).toMatchObject({
    ad_storage: 'granted',
    ad_user_data: 'granted',
    analytics_storage: 'granted',
  });
});

test('declining keeps the pixels off for good', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'প্রত্যাখ্যান' }).click();
  await page.goto('/shop');

  expect(await hasScript(page, 'fb-pixel-script')).toBe(false);
  expect(await hasScript(page, 'tt-pixel-script')).toBe(false);
  expect(await consentState(page)).toMatchObject({ ad_storage: 'denied' });
});

test('the advertising cookies come from the server, so Safari cannot cut them to 7 days', async ({ page, context }) => {
  // Arrive the way an ad click does.
  await page.goto('/?fbclid=IwAR_e2e_click&ttclid=E.C.P.e2e');
  await expect.poll(async () => (await context.cookies()).some((c) => c.name === '_imm_uid')).toBe(true);

  const cookies = await context.cookies();
  const byName = Object.fromEntries(cookies.map((c) => [c.name, c]));

  // The click id is captured and shaped the way Meta expects.
  expect(byName._fbc?.value).toMatch(/^fb\.1\.\d+\.IwAR_e2e_click$/);
  expect(byName._ttclid?.value).toBe('E.C.P.e2e');
  // _fbp is minted even though the pixel never loaded (no consent given), so a
  // server-side conversion still has a browser id to match on.
  expect(byName._fbp?.value).toMatch(/^fb\.1\.\d+\.\d+$/);

  // The lifetimes are the point. A script-written cookie would be capped to 7
  // days by WebKit; these are Set-Cookie from the server and keep the full
  // window. Allow a day of slack either side.
  const days = (c?: { expires: number }) => (c ? (c.expires * 1000 - Date.now()) / 86400000 : 0);
  expect(days(byName._imm_uid)).toBeGreaterThan(364);
  expect(days(byName._fbc)).toBeGreaterThan(89);
  expect(days(byName._fbp)).toBeGreaterThan(89);
  expect(days(byName._ttclid)).toBeGreaterThan(89);

  // And they survive the visitor coming back later in the session.
  await page.goto('/shop');
  const again = Object.fromEntries((await context.cookies()).map((c) => [c.name, c.value]));
  expect(again._fbc).toBe(byName._fbc?.value);
  expect(again._imm_uid).toBe(byName._imm_uid?.value);
});
