import { test, expect, type Page, type Locator } from '@playwright/test';

/**
 * Storefront regression suite. Runs against the mock API (fixtures in
 * e2e/fixtures/data.mjs) — no real orders, payments, SMS or courier calls.
 */

const bn = new Intl.NumberFormat('bn-BD');
const price = (n: number) => `৳${bn.format(n)}`;

type DataLayerEvent = Record<string, unknown>;

async function dlCount(page: Page, event: string) {
  return page.evaluate((name) => {
    const dl = (window as unknown as { dataLayer?: DataLayerEvent[] }).dataLayer || [];
    return dl.filter((e) => e && e.event === name).length;
  }, event);
}

async function addViaProductPage(page: Page, slug: string) {
  await page.goto(`/product/${slug}`);
  await page.getByRole('button', { name: 'কার্টে যোগ করুন', exact: true }).click();
  await expect(page.getByText('কার্টে যোগ হয়েছে').first()).toBeVisible();
}

/**
 * Answer the two-part location question: district, then thana.
 *
 * The thana field is scoped to the district and stays disabled until one is
 * chosen, so the district is not optional set-up here — it is the first half
 * of the answer. Typing in the thana field is still not enough on its own:
 * only a chosen row (or the explicit "write your own" row) sets the zone.
 */
async function pickArea(scope: Page | Locator, district: string, query: string, option: RegExp) {
  await scope.getByLabel('জেলা', { exact: true }).selectOption(district);
  const input = scope.getByLabel('থানা / এলাকা', { exact: true });
  await input.click();
  await input.fill(query);
  await scope.getByRole('option', { name: option }).first().click();
}

async function fillDelivery(
  page: Page,
  scope: Page | ReturnType<Page['getByRole']>,
  opts: { area?: { district: string; query: string; option: RegExp }; address?: string } = {},
) {
  await scope.getByLabel('পূর্ণ নাম', { exact: true }).fill('টেস্ট গ্রাহক');
  // Bangla digits are normalized by the shared phone module. NB: 01712345678
  // is a sequential pattern and would now be blocked, so use an ordinary number.
  await scope.getByLabel('মোবাইল নম্বর', { exact: true }).fill('০১৭১২৮৪৫৬৩০');
  await scope.getByLabel('সম্পূর্ণ ঠিকানা', { exact: true }).fill(opts.address ?? 'বাসা ১২, রোড ৩, ধানমন্ডি');
  const area = opts.area ?? { district: 'ঢাকা', query: 'dhanmondi', option: /^ধানমন্ডি ·/ };
  await pickArea(scope, area.district, area.query, area.option);
}

test.beforeEach(async ({ page, request }) => {
  await request.post('/__mock/reset');
  await request.post('/__mock/mode', { data: { mode: 'ok' } });
  await page.addInitScript(() => {
    try { localStorage.setItem('imegamart_cookie_consent', 'declined'); } catch { /* ignore */ }
  });
});

test.describe('trustworthy information', () => {
  test('category counts come from the catalogue and empty categories are hidden', async ({ page }) => {
    await page.goto('/');
    const cats = page.locator('section[aria-labelledby="home-categories"]');
    await expect(cats.getByRole('link', { name: /ইলেকট্রনিক্স/ })).toContainText(`${bn.format(4)}টি পণ্য`);
    await expect(cats.getByRole('link', { name: /গ্রোসারি/ })).toHaveCount(0);
    await page.goto('/shop');
    await expect(page.getByText(`${bn.format(10)}টি পণ্য`)).toBeVisible();
  });

  test('no viewer counters or invented purchase popups, even after waiting', async ({ page }) => {
    // Nobody else has this page open, so ANY viewer count here would have to be
    // invented. The live badge added later is driven by real concurrent
    // sessions (api/product-presence.php) and stays hidden at zero — this test
    // is what stops it from ever regressing into a timer-driven fake.
    await page.clock.install();
    await page.goto('/product/premium-wireless-earbuds');
    await page.clock.fastForward('00:50');
    await expect(page.getByText(/দেখছেন|কিনেছেন/)).toHaveCount(0);
  });

  test('rating in the product header matches the approved review list', async ({ page }) => {
    await page.goto('/product/premium-wireless-earbuds');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/ওয়্যারলেস ইয়ারবাডস/);
    await expect(page.getByRole('heading', { name: `রিভিউ (${bn.format(2)})` })).toBeVisible();
    await expect(page.getByRole('img', { name: new RegExp(`${bn.format(2)}টি রিভিউ`) }).first()).toBeVisible();
    const text = await page.locator('main').innerText();
    expect(text).not.toContain(bn.format(125));
    expect(text).not.toContain('125');
  });

  test('discounts appear only when pricing supports them', async ({ page }) => {
    await page.goto('/product/premium-wireless-earbuds');
    await expect(page.locator('main').getByText(`${bn.format(19)}% ছাড়`).first()).toBeVisible();
    await page.goto('/product/stainless-steel-water-bottle');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('main s')).toHaveCount(0);
  });

  test('photos match the product; a missing photo shows a neutral state', async ({ page }) => {
    await page.goto('/product/led-desk-lamp');
    await expect(page.locator('[data-product-gallery] img').first()).toHaveAttribute('src', /desk-lamp\.jpg/);
    await page.goto('/product/fabric-storage-box-set');
    const gallery = page.locator('[data-product-gallery]');
    await expect(gallery.getByText('ছবি এখনো যোগ হয়নি')).toBeVisible();
    await expect(page.locator('img[src*="placeholder.svg"]')).toHaveCount(0);
  });

  test('WhatsApp links use the configured business number, never the placeholder', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'WhatsApp-এ চ্যাট করুন' })).toHaveAttribute('href', /8801555000000/);
    await page.goto('/contact');
    // The contact links render once settings arrive; reading them before that raced.
    await expect(page.locator('a[href*="wa.me"]').first()).toBeAttached();
    const hrefs = await page.locator('a[href*="wa.me"]').evaluateAll((els) => els.map((e) => e.getAttribute('href') || ''));
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.every((h) => h.includes('8801555000000'))).toBe(true);
  });

  test('an API outage shows an honest notice — never demo products', async ({ page, request }) => {
    await request.post('/__mock/mode', { data: { mode: 'down' } });
    await page.goto('/');
    await expect(page.getByText('পণ্যের তথ্য এখন লোড করা যাচ্ছে না')).toBeVisible();
    await expect(page.getByText('প্রিমিয়াম ওয়্যারলেস ইয়ারবাড')).toHaveCount(0);
    await expect(page.getByText(/রেটিং/)).toHaveCount(0);
    await page.goto('/product/led-desk-lamp');
    await expect(page.getByText('পণ্যের তথ্য এখন লোড করা যাচ্ছে না')).toBeVisible();
    await request.post('/__mock/mode', { data: { mode: 'ok' } });
    await page.getByRole('button', { name: 'আবার চেষ্টা করুন' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/ডেস্ক ল্যাম্প/);
  });

  test('homepage headings carry no emoji and each product appears once', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('timer')).toBeVisible();
    const headings = await page.locator('main h2').allInnerTexts();
    expect(headings.join(' ')).not.toMatch(/\p{Extended_Pictographic}/u);
    const names = await page.locator('main article h3').allInnerTexts();
    expect(new Set(names).size).toBe(names.length);
  });
});

test.describe('layout, touch targets and accessibility', () => {
  test('logo sits at the left of the header', async ({ page }) => {
    await page.goto('/');
    const box = await page.getByRole('link', { name: /I Mega Mart — হোম/ }).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeLessThan(120);
    expect(box!.height).toBeGreaterThanOrEqual(32);
  });

  test('purchase buttons are at least 44px tall', async ({ page }) => {
    await page.goto('/product/premium-wireless-earbuds');
    for (const name of ['এখনই কিনুন', 'কার্টে যোগ করুন']) {
      const b = await page.getByRole('button', { name, exact: true }).boundingBox();
      expect(b!.height, name).toBeGreaterThanOrEqual(44);
    }
  });

  test('no content overflows horizontally from 320px to 1440px', async ({ page, browserName, isMobile }) => {
    test.skip(isMobile || browserName !== 'chromium', 'width sweep runs once, on desktop Chrome');
    test.setTimeout(240_000);
    const routes = ['/', '/shop', '/product/premium-wireless-earbuds', '/product/cotton-casual-tshirt', '/cart', '/contact', '/track-order', '/faq', '/login'];
    for (const width of [320, 360, 390, 430, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const route of routes) {
        await page.goto(route);
        await page.waitForLoadState('networkidle');
        const offenders = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          return [...document.querySelectorAll('body *')].filter((el) => {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0 || r.right <= vw + 1) return false;
            for (let p = el.parentElement; p; p = p.parentElement) {
              const s = getComputedStyle(p);
              if (s.overflowX === 'auto' || s.overflowX === 'scroll' || s.overflowX === 'hidden') return false;
            }
            return true;
          }).slice(0, 3).map((el) => `${el.tagName}.${String((el as HTMLElement).className).slice(0, 50)}`);
        });
        expect(offenders, `${route} @ ${width}px`).toEqual([]);
      }
    }
  });

  test('reduced-motion users get no auto-advancing hero', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'স্লাইড থামান' })).toHaveCount(0);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.reload();
    await expect(page.getByRole('button', { name: 'স্লাইড থামান' })).toBeVisible();
  });

  // Runs everywhere, including WebKit and the phone projects, where the
  // Tab-order test below cannot be driven. Without this, the skip link was
  // completely untested on Safari — the browser most likely to break it.
  test('skip link exists and points at the main landmark', async ({ page }) => {
    await page.goto('/');
    const skip = page.getByRole('link', { name: 'মূল বিষয়বস্তুতে যান' });
    await expect(skip).toHaveCount(1);
    await expect(skip).toHaveAttribute('href', '#main-content');
    const main = page.locator('#main-content');
    await expect(main).toHaveCount(1);
    // The target must be focusable, or activating the link does nothing.
    await expect(main).toHaveAttribute('tabindex', '-1');
  });

  test('skip link moves focus to the main content', async ({ page, isMobile, browserName }) => {
    test.skip(isMobile || browserName === 'webkit', 'keyboard Tab order test (desktop Chrome/Firefox)');
    await page.goto('/');
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'মূল বিষয়বস্তুতে যান' });
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();
  });

  test('cookie banner is in Bangla and remembers the choice', async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ baseURL, locale: 'bn-BD' });
    const page = await ctx.newPage();
    await page.goto('/');
    const banner = page.getByRole('region', { name: 'কুকি সম্মতি' });
    await expect(banner).toBeVisible();
    await expect(page.getByText('We use cookies')).toHaveCount(0);
    await banner.getByRole('button', { name: 'প্রত্যাখ্যান' }).click();
    await expect(banner).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('imegamart_cookie_consent'))).toBe('declined');
    await ctx.close();
  });

  test('language switch works from the phone menu', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone menu only; desktop has the header switch');
    await page.goto('/');
    // On phones the switch lives inside the menu, so it was previously
    // unreachable by any test and the whole path went unverified.
    await page.getByRole('button', { name: 'মেনু' }).click();
    await page.getByRole('button', { name: /Switch to English|English/ }).first().click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });

  test('language switch updates copy and the document language', async ({ page, isMobile }) => {
    test.skip(isMobile, 'header switch is shown from md up; phones use the menu');
    await page.goto('/');
    await page.getByRole('button', { name: 'Switch to English' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Shop' })).toBeVisible();
  });
});

test.describe('shopping flows', () => {
  test('search works with touch and keyboard', async ({ page, isMobile }) => {
    await page.goto('/');
    if (isMobile) await page.getByRole('button', { name: 'পণ্য খুঁজুন' }).click();
    const input = page.getByRole('searchbox', { name: 'পণ্য খুঁজুন' }).first();
    await input.fill('স্পিকার');
    await page.getByRole('link', { name: /পোর্টেবল ব্লুটুথ স্পিকার/ }).first().click();
    await expect(page).toHaveURL(/portable-bluetooth-speaker/);
  });

  test('cart: add, persist, change quantity, remove — each tracked exactly once', async ({ page }) => {
    await page.goto('/product/smart-watch-fitness');
    await page.getByRole('button', { name: 'কার্টে যোগ করুন', exact: true }).click();
    await expect(page.getByText('কার্টে যোগ হয়েছে').first()).toBeVisible();
    expect(await dlCount(page, 'add_to_cart')).toBe(1);

    await page.goto('/cart');
    await page.reload();
    const row = page.getByRole('listitem').filter({ hasText: 'স্মার্ট ওয়াচ' });
    await expect(row).toBeVisible();
    const inc = row.getByRole('button', { name: 'পরিমাণ বাড়ান' });
    expect((await inc.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await inc.click();
    await expect(row.locator('output')).toHaveText(bn.format(2));
    await expect(page.getByText('মোট (ডেলিভারি ছাড়া)')).toBeVisible();
    await row.getByRole('button', { name: /কার্ট থেকে সরান/ }).click();
    await expect(page.getByText('আপনার কার্ট খালি')).toBeVisible();
    expect(await dlCount(page, 'remove_from_cart')).toBe(1);
  });

  test('products with required options ask for a choice first', async ({ page }) => {
    await page.goto('/shop');
    await expect(page.getByRole('link', { name: 'অপশন বেছে নিন' }).first()).toBeVisible();
    await page.goto('/product/running-shoes-ultralight');
    await page.getByRole('button', { name: 'কার্টে যোগ করুন', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'সাইজ' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^43/ })).toBeDisabled();
    await page.getByRole('button', { name: '42', exact: true }).click();
    await page.getByRole('button', { name: 'কার্টে যোগ করুন', exact: true }).click();
    await expect(page.getByText('কার্টে যোগ হয়েছে').first()).toBeVisible();
  });

  test('coupon errors show beside the field; a valid coupon adds a discount line', async ({ page }) => {
    await addViaProductPage(page, 'smart-watch-fitness');
    await page.goto('/cart');
    const input = page.getByLabel('কুপন কোড');
    await input.fill('WRONG');
    await page.getByRole('button', { name: 'প্রয়োগ' }).click();
    await expect(page.getByText('কুপন কোডটি সঠিক নয় বা মেয়াদ শেষ।')).toBeVisible();
    await input.fill('SAVE10');
    await page.getByRole('button', { name: 'প্রয়োগ' }).click();
    await expect(page.getByText('কুপন প্রয়োগ হয়েছে: SAVE10')).toBeVisible();
    await expect(page.getByText(`−${price(200)}`)).toBeVisible();
  });

  test('checkout: inline validation, honest delivery, server-matching total, no duplicate orders', async ({ page, request }) => {
    await addViaProductPage(page, 'smart-watch-fitness');
    await page.goto('/checkout');
    await expect(page.getByText('মোট (ডেলিভারি ছাড়া)').first()).toBeVisible();
    // Nagad is switched off in the fixtures: shown, marked unavailable, not selectable.
    await expect(page.getByRole('radio', { name: /Nagad/ })).toBeDisabled();

    await page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).click();
    await expect(page.getByText('আপনার নাম লিখুন')).toBeVisible();
    // The phone message is now the exact wording the PHP gate returns.
    await expect(page.getByText('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।')).toBeVisible();
    // A bad phone takes focus ahead of other empty fields.
    await expect(page.locator('#co-phone')).toBeFocused();

    await fillDelivery(page, page);
    await expect(page.getByText('ডেলিভারি (ঢাকা)').first()).toBeVisible();
    await expect(page.getByText(price(70)).first()).toBeVisible();
    const payable = price(2490 + 70);
    await expect(page.getByText('মোট পরিশোধযোগ্য').first()).toBeVisible();
    await expect(page.getByText(payable).first()).toBeVisible();

    await page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).dblclick();
    await expect(page).toHaveURL(/order-confirmed/);
    await expect(page.getByRole('heading', { name: 'অর্ডার সফল হয়েছে' })).toBeVisible();
    const orders = await (await request.get('/__mock/orders')).json();
    expect(orders).toHaveLength(1);
    expect(orders[0].total).toBe(2490 + 70);
    expect(orders[0].phone).toBe('01712845630');
    await expect(page.getByText(payable).first()).toBeVisible();
    expect(await dlCount(page, 'purchase')).toBe(1);
  });

  test('a wallet order cannot be placed without a send-money number and transaction ID', async ({ page, request }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await fillDelivery(page, page);

    // Rocket is configured in fixtures; Nagad is switched off and cannot be chosen.
    await expect(page.getByRole('radio', { name: /Nagad/ })).toBeDisabled();
    await page.getByRole('radio', { name: /Rocket/ }).check();

    // The shop's receiving number and the amount to send are both shown up front.
    await expect(page.getByText('01900000000')).toBeVisible();
    const total = 1150 + 70;
    await expect(page.getByText(price(Math.ceil(total * 1.018)))).toBeVisible();

    await page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).click();
    await expect(page.getByText('সঠিক মোবাইল নম্বর দিন')).toBeVisible();
    await expect(page.locator('#co-payment-phone')).toBeFocused();
    expect(await (await request.get('/__mock/orders')).json()).toHaveLength(0);

    // A malformed transaction ID is rejected beside the field, not on the server.
    await page.locator('#co-payment-phone').fill('01812345678');
    await page.locator('#co-payment-txn').fill('abc');
    await page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).click();
    await expect(page.getByText(/ট্রানজেকশন আইডি সঠিক নয়/)).toBeVisible();
    expect(await (await request.get('/__mock/orders')).json()).toHaveLength(0);

    // A real one goes through, and the evidence reaches the order record.
    await page.locator('#co-payment-txn').fill('9fd8a1bc72');
    await page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).click();
    await expect(page).toHaveURL(/order-confirmed/);
    const orders = await (await request.get('/__mock/orders')).json();
    expect(orders).toHaveLength(1);
    expect(orders[0].payment).toBe('rocket');
    expect(orders[0].paymentPhone).toBe('01812345678');
    expect(orders[0].paymentTxnId).toBe('9FD8A1BC72');
    expect(orders[0].total).toBe(total);
  });

  test('cash on delivery asks for no payment details at all', async ({ page, request }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await fillDelivery(page, page);
    await page.getByRole('radio', { name: /ক্যাশ অন ডেলিভারি/ }).check();
    await expect(page.locator('#co-payment-txn')).toHaveCount(0);
    await page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).click();
    await expect(page).toHaveURL(/order-confirmed/);
    const orders = await (await request.get('/__mock/orders')).json();
    expect(orders[0].payment).toBe('cod');
    expect(orders[0].paymentTxnId).toBeNull();
  });

  test('phone field: quiet while typing, warns on blur, blocks Place Order', async ({ page, request }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');

    const phone = page.locator('#co-phone');
    const placeOrder = page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).first();

    // Nothing may be said while an incomplete number is still being typed —
    // accusing someone mid-entry is the failure mode we must avoid.
    await phone.fill('01712');
    await expect(page.getByText('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।')).toHaveCount(0);
    await expect(placeOrder).toBeEnabled();

    // On blur, an incomplete entry is a real error.
    await phone.blur();
    await expect(page.getByText('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।')).toBeVisible();
    await expect(phone).toHaveAttribute('aria-invalid', 'true');
    const describedBy = await phone.getAttribute('aria-describedby');
    expect(describedBy).toContain('co-phone-error');
    await expect(placeOrder).toBeDisabled();

    // A complete but wrong number is judged immediately, without waiting for blur.
    await phone.fill('013333333333');
    await expect(page.getByText('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।')).toBeVisible();
    await expect(placeOrder).toBeDisabled();

    // A configured suspicious pattern gets the other required message.
    await phone.fill('01711111111');
    await expect(page.getByText('এই নম্বরটি দিয়ে অর্ডার করা যাচ্ছে না। নম্বরটি যাচাই করুন বা সহায়তার জন্য যোগাযোগ করুন।')).toBeVisible();
    await expect(placeOrder).toBeDisabled();

    // The rest of checkout keeps working and nothing typed is lost.
    await pickArea(page, 'ঢাকা', 'dhanmondi', /^ধানমন্ডি ·/);
    await expect(page.getByText('ডেলিভারি (ঢাকা)').first()).toBeVisible();
    await expect(page.getByLabel('সম্পূর্ণ ঠিকানা', { exact: true })).toBeEditable();

    // Nothing was submitted at any point.
    expect(await (await request.get('/__mock/orders')).json()).toHaveLength(0);

    // A paste in international form clears the warning without a spurious error.
    await phone.fill('+880 1712-845630');
    await expect(page.getByText('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।')).toHaveCount(0);
    await expect(placeOrder).toBeEnabled();
  });

  test('a server rejection the browser allowed stays inline, never a success page', async ({ page, request }) => {
    // A blacklist lives only on the server — the browser has no copy and will
    // happily accept this perfectly ordinary number. This is the real case
    // where the authoritative gate overrules the inline hint.
    await request.post('/__mock/blacklist', { data: { phone: '01712845630' } });

    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await fillDelivery(page, page);

    // The browser sees nothing wrong, so Place Order is enabled.
    const placeOrder = page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).first();
    await expect(placeOrder).toBeEnabled();
    await placeOrder.click();

    // Same inline warning, still in checkout, no order created anywhere.
    await expect(page.getByText('এই নম্বরটি দিয়ে অর্ডার করা যাচ্ছে না। নম্বরটি যাচাই করুন বা সহায়তার জন্য যোগাযোগ করুন।')).toBeVisible();
    await expect(page.locator('#co-phone')).toHaveAttribute('aria-invalid', 'true');
    await expect(page).not.toHaveURL(/order-confirmed/);
    await expect(page.getByRole('heading', { name: 'অর্ডার সফল হয়েছে' })).toHaveCount(0);
    expect(await (await request.get('/__mock/orders')).json()).toHaveLength(0);

    // No Purchase analytics event fired for a rejected submission.
    expect(await dlCount(page, 'purchase')).toBe(0);

    // Submission stays blocked until the number is actually changed.
    await expect(placeOrder).toBeDisabled();
  });

  test('an accepted order is unaffected by the gate', async ({ page, request }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await fillDelivery(page, page);
    await page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).first().click();
    await expect(page).toHaveURL(/order-confirmed/);
    const orders = await (await request.get('/__mock/orders')).json();
    expect(orders).toHaveLength(1);
    expect(orders[0].phone).toBe('01712845630');
    expect(await dlCount(page, 'purchase')).toBe(1);
  });

  test('delivery rules follow settings: outside Dhaka and free-delivery threshold', async ({ page }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await pickArea(page, 'চট্টগ্রাম', 'panchlaish', /^পাঁচলাইশ ·/);
    await expect(page.getByText('ডেলিভারি (ঢাকার বাইরে)').first()).toBeVisible();
    await expect(page.getByText(price(130)).first()).toBeVisible();
    await addViaProductPage(page, 'portable-bluetooth-speaker');
    await page.goto('/checkout');
    // The draft survives the round trip, thana and all.
    await expect(page.getByLabel('জেলা', { exact: true })).toHaveValue('চট্টগ্রাম');
    await expect(page.getByLabel('থানা / এলাকা', { exact: true })).toHaveValue('পাঁচলাইশ');
    await expect(page.getByText('ফ্রি').first()).toBeVisible();
  });

  test('a failed order keeps the customer’s details and explains what happened', async ({ page, request }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await fillDelivery(page, page, { address: 'FAIL টেস্ট ঠিকানা' });
    await page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'অর্ডার তৈরি করতে সমস্যা হয়েছে' })).toBeVisible();
    await expect(page).toHaveURL(/\/checkout/);
    await expect(page.getByLabel('পূর্ণ নাম', { exact: true })).toHaveValue('টেস্ট গ্রাহক');
    expect(await (await request.get('/__mock/orders')).json()).toHaveLength(0);
  });

  test('Buy Now: its own route, back returns to the product, kept input and a completed order', async ({ page, request }) => {
    // Buy Now was a bottom sheet; it is now a route, so the focus-trap, Escape
    // and body-lock assertions this test used to make no longer have a subject.
    // Back navigation and draft survival are the route-era equivalents.
    await page.goto('/product/premium-wireless-earbuds');
    await page.getByRole('button', { name: 'এখনই কিনুন', exact: true }).click();
    await expect(page).toHaveURL(/\/checkout\?mode=buynow/);
    await expect(page.locator('aside li')).toHaveCount(1);
    await expect.poll(() => page.locator('aside img').first().evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);

    await page.getByLabel('পূর্ণ নাম', { exact: true }).fill('রহিম');
    await page.goBack();
    await expect(page).toHaveURL(/\/product\/premium-wireless-earbuds/);

    await page.getByRole('button', { name: 'এখনই কিনুন', exact: true }).click();
    await expect(page.getByLabel('পূর্ণ নাম', { exact: true })).toHaveValue('রহিম');
    await fillDelivery(page, page);
    await page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).first().click();
    await expect(page).toHaveURL(/order-confirmed/);
    const orders = await (await request.get('/__mock/orders')).json();
    expect(orders).toHaveLength(1);
    expect(orders[0].total).toBe(1450 + 70);
    // Buy Now never touched the cart.
    await page.goto('/cart');
    await expect(page.getByText('আপনার কার্ট খালি')).toBeVisible();
  });

  /**
   * Two bugs that both showed up as "I added something and the sum is wrong":
   *
   *   1. The checkout upsell called addToCart(). A Buy Now checkout does not
   *      read the cart, so the product never joined the summary, the total or
   *      the order — but the button showed a tick.
   *   2. Delivery was priced with the CART's subtotal even in Buy Now mode, so
   *      a big cart left in the background bought free delivery for a small
   *      Buy Now order. orders.php prices the lines actually submitted, so the
   *      customer would have been charged for delivery the page showed as free.
   */
  test('Buy Now: an upsell joins THIS order, and the cart cannot pay for its delivery', async ({ page, request }) => {
    // ৳6,900 sitting in the cart — past the ৳3,000 free-delivery threshold, and
    // nothing to do with the order about to be placed.
    await addViaProductPage(page, 'portable-bluetooth-speaker');

    await page.goto('/product/led-desk-lamp');
    await page.getByRole('button', { name: 'এখনই কিনুন', exact: true }).click();
    await expect(page).toHaveURL(/\/checkout\?mode=buynow/);
    await expect(page.locator('aside li')).toHaveCount(1);

    await fillDelivery(page, page);
    // Charged, not free: the speaker in the cart is not part of this order.
    await expect(page.getByText(price(1150)).first()).toBeVisible();
    await expect(page.getByText('ডেলিভারি (ঢাকা)').first()).toBeVisible();
    await expect(page.getByText(price(1150 + 70)).first()).toBeVisible();

    // Add the ৳399 bottle from "more from the same category".
    await page.getByRole('button', { name: /স্টেইনলেস স্টিল পানির বোতল.* এই অর্ডারে যোগ করুন/ }).click();
    await expect(page.locator('aside li')).toHaveCount(2);
    await expect(page.getByText(price(1150 + 399 + 70)).first()).toBeVisible();

    await page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).first().click();
    await expect(page).toHaveURL(/order-confirmed/);

    const orders = await (await request.get('/__mock/orders')).json();
    expect(orders).toHaveLength(1);
    expect(orders[0].items).toHaveLength(2);
    expect(orders[0].total).toBe(1150 + 399 + 70);

    // And the cart it was never part of is still exactly as it was.
    await page.goto('/cart');
    await expect(page.getByText(price(6900)).first()).toBeVisible();
  });

  test('shop filters live in the URL and survive going back from a product', async ({ page, isMobile }) => {
    test.skip(isMobile, 'desktop sidebar filters');
    await page.goto('/shop');
    await page.getByRole('checkbox', { name: 'শুধু স্টকে আছে' }).first().check();
    await expect(page).toHaveURL(/stock=1/);
    await expect(page.getByRole('heading', { name: /ল্যাপটপ ব্যাকপ্যাক/ })).toHaveCount(0);
    await page.getByLabel('সাজান').selectOption('price_asc');
    await expect(page).toHaveURL(/sort=price_asc/);
    await page.getByRole('heading', { name: /স্টেইনলেস স্টিল পানির বোতল/ }).getByRole('link').click();
    await expect(page).toHaveURL(/stainless-steel-water-bottle/);
    await page.goBack();
    await expect(page).toHaveURL(/sort=price_asc/);
    await expect(page.getByRole('checkbox', { name: 'শুধু স্টকে আছে' }).first()).toBeChecked();
    await page.getByRole('button', { name: 'সব ফিল্টার মুছুন' }).click();
    await expect(page).not.toHaveURL(/stock=1/);
  });

  test('mobile filter sheet opens as a dialog and closes with Escape', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone layout only');
    await page.goto('/shop');
    await page.getByRole('button', { name: /ফিল্টার/ }).click();
    const sheet = page.getByRole('dialog', { name: 'ফিল্টার' });
    await expect(sheet).toBeVisible();
    await sheet.getByLabel('শুধু স্টকে আছে').check();
    await expect(page).toHaveURL(/stock=1/);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  });

  test('order tracking finds an order by phone number', async ({ page, request }) => {
    await request.post('/api/orders.php', {
      data: {
        customerName: 'টেস্ট গ্রাহক', customerPhone: '01712845630', district: 'ঢাকা', address: 'বাসা ১',
        items: [{ productId: '103', productName: 'x', quantity: 1, price: 1 }], payment: 'cod',
      },
    });
    await page.goto('/track-order');
    await page.getByLabel('মোবাইল নম্বর').fill('+880 1712-845630');
    await page.getByRole('button', { name: 'অর্ডার খুঁজুন' }).click();
    await page.getByRole('button', { name: /#IM/ }).first().click();
    await expect(page.getByText('স্ট্যাটাস: অপেক্ষমাণ')).toBeVisible();
    await expect(page.getByText(price(2490 + 70)).first()).toBeVisible();
  });
});
