import { test, expect, type Page } from '@playwright/test';

/**
 * Two things that were quietly costing the shop its ad attribution.
 *
 * 1. Nothing was measured until someone pressed the cookie button. Most
 *    visitors never press it; the banner is now gone and everyone is measured.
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

test('every visitor is measured: there is no cookie banner to answer', async ({ page }) => {
  // The owner removed the banner on 2026-10-15; the privacy policy discloses the tags.
  await page.goto('/');
  // Said after the page has settled, a moment after index.html's own tag is there.
  await expect.poll(() => consentState(page)).toMatchObject({
    ad_storage: 'granted',
    ad_user_data: 'granted',
    analytics_storage: 'granted',
  });
  expect(await hasScript(page, 'gtm-script')).toBe(true);
  // Test hosts (127.0.0.1) never load the real pixels, so e2e runs send nothing to Meta/TikTok.
  expect(await hasScript(page, 'fb-pixel-script')).toBe(false);
  expect(await hasScript(page, 'tt-pixel-script')).toBe(false);
  await expect(page.getByRole('button', { name: 'Accept' })).toHaveCount(0);
});

test("the shop's own browser is left out: an admin has signed in on it", async ({ page, context, baseURL }) => {
  const relayed: string[] = [];
  page.on('request', (r) => { if (/\/api\/track\/(facebook|tiktok)\.php/.test(r.url())) relayed.push(r.url()); });
  await context.addCookies([{ name: '_imm_staff', value: '1', url: baseURL! }]);
  await page.goto('/product/led-desk-lamp');
  await page.getByRole('button', { name: 'Add to Cart' }).first().click();
  await expect.poll(() => consentState(page)).not.toBeNull(); // tracking has started by now
  await page.goto('/shop');
  await expect.poll(() => consentState(page)).not.toBeNull();
  expect(relayed).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as { __immLive: boolean }).__immLive)).toBe(false);

  await context.clearCookies({ name: '_imm_staff' });
  await page.goto('/product/led-desk-lamp');
  await expect.poll(() => relayed.length).toBeGreaterThan(1);
});

test('the advertising cookies come from the server, so Safari cannot cut them to 7 days', async ({ page, context }) => {
  // Arrive the way an ad click does.
  await page.goto('/?fbclid=IwAR_e2e_click&ttclid=E.C.P.e2e');
  // index.html writes the visitor id, _fbp and _fbc first, and the server takes them over; _ttclid only
  // ever comes from the server.
  await expect.poll(async () => (await context.cookies()).some((c) => c.name === '_ttclid')).toBe(true);

  const cookies = await context.cookies();
  const byName = Object.fromEntries(cookies.map((c) => [c.name, c]));

  // The click id is captured and shaped the way Meta expects.
  expect(byName._fbc?.value).toMatch(/^fb\.1\.\d+\.IwAR_e2e_click$/);
  expect(byName._ttclid?.value).toBe('E.C.P.e2e');
  // A server-side conversion has a browser id to match on even before the pixel script loads.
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
