import { test, expect, type Page } from '@playwright/test';
import { chosenRate, fillContact, fillDelivery, openSummary, orderButton, shippingRates, summaryLine, writeCity } from './checkout';

/**
 * Storefront regression suite. Runs against the mock API (fixtures in
 * e2e/fixtures/data.mjs) — no real orders, payments, SMS or courier calls.
 */

const bn = new Intl.NumberFormat('en-IN');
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
  await page.getByRole('button', { name: 'Add to Cart', exact: true }).click();
  await expect(page.getByText('Added to cart').first()).toBeVisible();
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
    await expect(cats.getByRole('link', { name: `ইলেকট্রনিক্স, ${bn.format(4)} products` })).toBeVisible();
    await expect(cats.getByRole('link', { name: /গ্রোসারি/ })).toHaveCount(0);
    await page.goto('/shop');
    await expect(page.getByText(`${bn.format(10)} products`)).toBeVisible();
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
    await expect(page.getByRole('heading', { name: `Reviews (${bn.format(2)})` })).toBeVisible();
    await expect(page.getByRole('img', { name: new RegExp(`${bn.format(2)} reviews`) }).first()).toBeVisible();
    const text = await page.locator('main').innerText();
    expect(text).not.toContain(bn.format(125));
    expect(text).not.toContain('125');
  });

  test('discounts appear only when pricing supports them', async ({ page }) => {
    await page.goto('/product/premium-wireless-earbuds');
    await expect(page.locator('main').getByText(`${bn.format(19)}% off`).first()).toBeVisible();
    await page.goto('/product/stainless-steel-water-bottle');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // Beside the photo: a product seen earlier may be shown lower down with a real discount.
    await expect(page.locator('[data-product-gallery] + div s')).toHaveCount(0);
  });

  test('photos match the product; a missing photo shows a neutral state', async ({ page }) => {
    await page.goto('/product/led-desk-lamp');
    await expect(page.locator('[data-product-gallery] img').first()).toHaveAttribute('src', /desk-lamp\.jpg/);
    await page.goto('/product/fabric-storage-box-set');
    const gallery = page.locator('[data-product-gallery]');
    await expect(gallery.getByText('No photo yet')).toBeVisible();
    await expect(page.locator('img[src*="placeholder.svg"]')).toHaveCount(0);
  });

  test('WhatsApp links use the configured business number, never the placeholder', async ({ page, isMobile }) => {
    await page.goto('/');
    // A phone has it behind the round Chat button of the bottom bar.
    if (isMobile) await page.getByRole('button', { name: 'Chat', exact: true }).click();
    const chat = isMobile ? page.getByRole('link', { name: 'WhatsApp', exact: true }).first() : page.getByRole('link', { name: 'Chat on WhatsApp' });
    await expect(chat).toHaveAttribute('href', /8801555000000/);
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
    await expect(page.getByText("We can't load products right now")).toBeVisible();
    await expect(page.getByText('প্রিমিয়াম ওয়্যারলেস ইয়ারবাড')).toHaveCount(0);
    await expect(page.getByText(/Rating/)).toHaveCount(0);
    await page.goto('/product/led-desk-lamp');
    await expect(page.getByText("We can't load products right now")).toBeVisible();
    await request.post('/__mock/mode', { data: { mode: 'ok' } });
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/ডেস্ক ল্যাম্প/);
  });

  test('homepage headings carry no emoji', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('timer')).toBeVisible();
    const headings = await page.locator('main h2').allInnerTexts();
    expect(headings.join(' ')).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

test.describe('order bar on a phone', () => {
  test.beforeEach(({ isMobile }) => { test.skip(!isMobile, 'phones only'); });

  test('price and order button are on the first screen, in the place of the bottom menu', async ({ page }) => {
    await page.goto('/product/premium-wireless-earbuds');
    const order = page.getByRole('button', { name: 'অর্ডার করুন', exact: true });
    await expect(order).toBeInViewport({ ratio: 1 });
    expect((await order.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(page.getByText('পণ্য হাতে পেয়ে টাকা')).toBeInViewport();
    const menu = page.getByRole('navigation', { name: 'Mobile navigation' });
    await expect(menu).toBeHidden();
    await order.click();
    await expect(page).toHaveURL(/\/checkout\?mode=buynow/);
    await page.goto('/shop');
    await expect(menu).toBeVisible();
  });

  test('a missing choice is asked for on the screen, then the order goes on', async ({ page }) => {
    await page.goto('/product/cotton-casual-tshirt');
    const order = page.getByRole('button', { name: 'অর্ডার করুন', exact: true });
    await order.click();
    await expect(page.getByRole('alert').filter({ hasText: 'Please choose' })).toBeInViewport();
    await expect(page).toHaveURL(/\/product\/cotton-casual-tshirt/);
    await page.getByRole('button', { name: 'M', exact: true }).click();
    await order.click();
    await expect(page).toHaveURL(/\/checkout\?mode=buynow/);
  });

  test('nothing to order: no bar, the menu stays', async ({ page }) => {
    await page.goto('/product/backpack-laptop-bag');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Mobile navigation' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'অর্ডার করুন', exact: true })).toHaveCount(0);
  });
});

test.describe('layout, touch targets and accessibility', () => {
  test('logo sits at the left of the header', async ({ page, isMobile }) => {
    await page.goto('/');
    const box = await page.getByRole('link', { name: /I Mega Mart — Home/ }).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeLessThan(120);
    expect(box!.height).toBeGreaterThanOrEqual(isMobile ? 24 : 32);
  });

  test('purchase buttons are at least 44px tall', async ({ page }) => {
    await page.goto('/product/premium-wireless-earbuds');
    for (const name of ['Buy Now', 'Add to Cart']) {
      const b = await page.getByRole('button', { name, exact: true }).boundingBox();
      expect(b!.height, name).toBeGreaterThanOrEqual(44);
    }
  });

  test('no content overflows horizontally from 320px to 1440px', async ({ page, browserName, isMobile }) => {
    test.skip(isMobile || browserName !== 'chromium', 'width sweep runs once, on desktop Chrome');
    test.setTimeout(240_000);
    await addViaProductPage(page, 'premium-wireless-earbuds'); // the cart and checkout must not be empty
    const routes = ['/', '/shop', '/product/premium-wireless-earbuds', '/product/cotton-casual-tshirt', '/cart', '/checkout', '/contact', '/track-order', '/faq', '/login'];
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
            // Stop at <body>: its own overflow-x:hidden is what turns an overflow
            // into content nobody can reach, so it is no excuse.
            for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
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

  test('the hero moves on by itself, but not for visitors who asked for less motion', async ({ page }) => {
    await page.clock.install();
    const slide = page.getByRole('group', { name: /^Slide \d of 2$/ });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(slide).toHaveAccessibleName('Slide 1 of 2');
    await page.clock.fastForward('00:20');
    await expect(slide).toHaveAccessibleName('Slide 1 of 2');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.reload();
    await expect(slide).toHaveAccessibleName('Slide 1 of 2');
    await page.clock.fastForward('00:07');
    await expect(slide).toHaveAccessibleName('Slide 2 of 2');
  });

  // Runs everywhere, including WebKit and the phone projects, where the
  // Tab-order test below cannot be driven. Without this, the skip link was
  // completely untested on Safari — the browser most likely to break it.
  test('skip link exists and points at the main landmark', async ({ page }) => {
    await page.goto('/');
    const skip = page.getByRole('link', { name: 'Skip to main content' });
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
    await expect(page.locator('#main-content[tabindex]')).toBeAttached(); // the app has taken over from the first HTML
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();
  });

});

test.describe('shopping flows', () => {
  test('search works with touch and keyboard', async ({ page, isMobile }) => {
    await page.goto('/');
    if (isMobile) await page.getByRole('button', { name: 'Search products' }).click();
    const input = page.getByRole('searchbox', { name: 'Search products' }).first();
    await input.fill('স্পিকার');
    await page.getByRole('link', { name: /পোর্টেবল ব্লুটুথ স্পিকার/ }).first().click();
    await expect(page).toHaveURL(/portable-bluetooth-speaker/);
  });

  test('cart: add, persist, change quantity, remove — each tracked exactly once', async ({ page }) => {
    await page.goto('/product/smart-watch-fitness');
    await page.getByRole('button', { name: 'Add to Cart', exact: true }).click();
    await expect(page.getByText('Added to cart').first()).toBeVisible();
    expect(await dlCount(page, 'add_to_cart')).toBe(1);

    await page.goto('/cart');
    await page.reload();
    const row = page.getByRole('listitem').filter({ hasText: 'স্মার্ট ওয়াচ' });
    await expect(row).toBeVisible();
    const inc = row.getByRole('button', { name: 'Increase quantity' });
    expect((await inc.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await inc.click();
    await expect(row.locator('output')).toHaveText(bn.format(2));
    await expect(page.getByText('Total (excl. delivery)')).toBeVisible();
    await row.getByRole('button', { name: /from cart/ }).click();
    await expect(page.getByText('Your cart is empty')).toBeVisible();
    expect(await dlCount(page, 'remove_from_cart')).toBe(1);
  });

  test('a tap on Add to Cart before messages can be shown still gets its message', async ({ page }) => {
    // What shows messages is a file of its own that loads late. Hold it back, as a slow phone does.
    let arrive = () => {};
    const arrived = new Promise<void>((resolve) => { arrive = resolve; });
    await page.route(/\/assets\/sonner-[\w-]+\.js$/, async (route) => { await arrived; await route.continue(); });
    await page.goto('/product/led-desk-lamp');
    await page.getByRole('button', { name: 'Add to Cart', exact: true }).click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('imegamart_cart') ?? '')).toContain('led-desk-lamp');
    await expect(page.getByText('Added to cart')).toHaveCount(0);
    arrive();
    await expect(page.getByText('Added to cart')).toBeVisible();
    await expect(page.getByText('Added to cart')).toHaveCount(1);
  });

  test('products with required options ask for a choice first', async ({ page }) => {
    await page.goto('/shop');
    await expect(page.getByRole('link', { name: 'Choose options' }).first()).toBeVisible();
    await page.goto('/product/running-shoes-ultralight');
    await page.getByRole('button', { name: 'Add to Cart', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Size' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^43/ })).toBeDisabled();
    await page.getByRole('button', { name: '42', exact: true }).click();
    await page.getByRole('button', { name: 'Add to Cart', exact: true }).click();
    await expect(page.getByText('Added to cart').first()).toBeVisible();
  });

  test('coupon errors show beside the field; a valid coupon adds a discount line', async ({ page }) => {
    await addViaProductPage(page, 'smart-watch-fitness');
    await page.goto('/cart');
    await page.getByRole('button', { name: 'Have a coupon?' }).click();
    const input = page.getByLabel('Coupon code');
    await input.fill('WRONG');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByText('This coupon is invalid or expired.')).toBeVisible();
    await input.fill('SAVE10');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByText('Coupon applied: SAVE10')).toBeVisible();
    await expect(page.getByText(`−${price(200)}`)).toBeVisible();
  });

  test('checkout: inline validation, honest delivery, server-matching total, no duplicate orders', async ({ page, request }) => {
    await addViaProductPage(page, 'smart-watch-fitness');
    await page.goto('/checkout');
    await openSummary(page);
    // Inside Dhaka is selected and in the total from the start.
    await expect(chosenRate(page)).toHaveText(`Inside Dhaka${price(70)}`);
    await expect(summaryLine(page, 'Total')).toContainText(price(2490 + 70));
    // Nagad is switched off in the fixtures: shown, marked unavailable, not selectable.
    await expect(page.getByRole('radio', { name: /Nagad/ })).toBeDisabled();

    await orderButton(page).click();
    // The phone message is the exact wording the PHP gate returns.
    for (const message of ['Enter a valid 11-digit mobile number.', 'Please enter your name', 'Please enter your full address with thana', 'Please enter your city']) {
      await expect(page.getByText(message, { exact: true })).toBeVisible();
    }
    await expect(page.locator('#co-phone')).toBeFocused(); // the first mistake on the page
    expect(await (await request.get('/__mock/orders')).json()).toHaveLength(0);

    // Bangla digits are normalized by the shared phone module. NB: 01712345678 is a
    // sequential pattern and would be blocked, so use an ordinary number.
    await fillDelivery(page, { phone: '০১৭১২৮৪৫৬৩০' });
    await expect(page.getByLabel('Phone number', { exact: true })).toHaveValue('01712845630');
    await expect(page.locator('#checkout-form [aria-invalid="true"]')).toHaveCount(0);
    const payable = price(2490 + 70);
    await expect(summaryLine(page, 'Shipping')).toHaveText(price(70));
    await expect(summaryLine(page, 'Total')).toContainText(payable);

    await orderButton(page).dblclick();
    await expect(page).toHaveURL(/order-confirmed/);
    await expect(page.getByRole('heading', { name: 'We have received your order' })).toBeVisible();
    const orders = await (await request.get('/__mock/orders')).json();
    expect(orders).toHaveLength(1);
    expect(orders[0].total).toBe(2490 + 70);
    expect(orders[0].phone).toBe('01712845630');
    await expect(page.getByText(payable).first()).toBeVisible();
    expect(await dlCount(page, 'purchase')).toBe(0); // sent by the server on confirmation
    expect(await dlCount(page, 'order_placed')).toBe(1);
  });

  test('checkout: only the logo and the cart around the form, and nothing covers it on a phone', async ({ page, isMobile }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    const header = page.locator('header');
    await expect(header.getByRole('link')).toHaveCount(2);
    await expect(header.getByRole('link', { name: 'Cart, 1 item' })).toHaveAttribute('href', '/cart');
    for (const gone of ['Search products', 'Menu']) await expect(page.getByLabel(gone)).toHaveCount(0);
    await expect(page.locator('footer')).toHaveCount(0);
    // The summary: a closed bar with the total on a phone, always open beside the form on a computer.
    const summary = page.getByRole('complementary', { name: 'Order summary' });
    await expect(summary.getByText(price(1150 + 70))).toBeVisible();
    await expect(summary.locator('li')).toHaveCount(isMobile ? 0 : 1);
    const fixed = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => { const s = getComputedStyle(e); return s.position === 'fixed' && s.pointerEvents !== 'none' && e.getBoundingClientRect().height > 0; }).map((e) => e.outerHTML.slice(0, 80)));
    expect(fixed).toEqual([]);
    if (isMobile) {
      await openSummary(page);
      await expect(summary.locator('li')).toHaveCount(1);
      // The same total stands above the button; the discount code can be written there as well.
      const total = page.locator('#checkout-form').getByRole('button', { name: /^Total/ });
      await expect(total).toContainText('1 item');
      await expect(total).toContainText(price(1150 + 70));
      await page.getByRole('button', { name: 'Add discount' }).click();
      await page.locator('#co-end-coupon').fill('SAVE10');
      await page.locator('#co-end-coupon').press('Enter'); // applies the code, does not send the order
      await expect(total).toContainText(price(1150 - 115 + 70));
      await expect(page).toHaveURL(/\/checkout$/);
    }
  });

  test('checkout: phone and email are two fields; only the phone is needed', async ({ page, request }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await page.locator('#co-phone').fill('01712845630');
    // Each is asked once, the phone first.
    expect(await page.locator('#checkout-form input:is([type=tel], [type=email])').evaluateAll((els) => els.map((e) => e.id))).toEqual(['co-phone', 'co-email']);
    await page.locator('#co-lastName').fill('রহিম'); // one name is enough
    await page.locator('#co-address').fill('House 7');
    await writeCity(page, 'Uttara');

    // An email that is written has to be right, and says so when the field is left.
    const email = page.getByLabel('Email (optional)', { exact: true });
    await email.fill('rahim@');
    await email.blur();
    await expect(page.getByText('Enter a valid email address')).toBeVisible();
    await orderButton(page).click();
    await expect(email).toBeFocused();
    expect(await (await request.get('/__mock/orders')).json()).toHaveLength(0);

    await email.fill('rahim@example.com');
    await page.getByLabel('Email me with news and offers').check();
    const sent = page.waitForRequest((r) => r.url().includes('/api/orders.php') && r.method() === 'POST');
    await orderButton(page).click();
    expect((await sent).postDataJSON()).toMatchObject({ customerName: 'রহিম', customerPhone: '01712845630', customerEmail: 'rahim@example.com', note: 'Wants offers by email', address: 'House 7, Uttara' });
    await expect(page).toHaveURL(/order-confirmed/);

    // Without an email the order goes through as well.
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await fillDelivery(page, { phone: '01712845630' });
    await expect(page.locator('#co-email')).toHaveValue('');
    await orderButton(page).click();
    await expect(page).toHaveURL(/order-confirmed/);
    expect(await (await request.get('/__mock/orders')).json()).toHaveLength(2);
  });

  test('checkout: "Save this information for next time" fills the form on the next visit', async ({ page }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await fillDelivery(page, { phone: '01712845630', city: 'Sylhet' });
    await page.getByLabel('Save this information for next time').check();
    await orderButton(page).click();
    await expect(page).toHaveURL(/order-confirmed/);
    await page.evaluate(() => sessionStorage.clear()); // another day, another tab
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await expect(page.locator('#co-city')).toHaveValue('Sylhet');
    await expect(page.locator('#co-phone')).toHaveValue('01712845630');
    await expect(chosenRate(page)).toHaveText(`Outside Dhaka${price(130)}`);
    // Not ticked any more: the next order forgets it.
    await page.getByLabel('Save this information for next time').uncheck();
    await orderButton(page).click();
    await expect(page).toHaveURL(/order-confirmed/);
    await page.evaluate(() => sessionStorage.clear());
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await expect(page.locator('#co-city')).toHaveValue('');
  });

  test('a wallet order cannot be placed without a send-money number and transaction ID', async ({ page, request }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await fillDelivery(page, { phone: '01712845630' });

    // Rocket is configured in fixtures; Nagad is switched off and cannot be chosen.
    await expect(page.getByRole('radio', { name: /Nagad/ })).toBeDisabled();
    await page.getByRole('radio', { name: /Rocket/ }).check();

    // The shop's receiving number and the amount to send are both shown up front.
    await expect(page.getByText('01900000000')).toBeVisible();
    const total = 1150 + 70;
    await expect(page.getByText(price(Math.ceil(total * 1.018)))).toBeVisible();

    await orderButton(page).click();
    await expect(page.getByText('Enter a valid mobile number')).toBeVisible();
    await expect(page.locator('#co-payment-phone')).toBeFocused();
    expect(await (await request.get('/__mock/orders')).json()).toHaveLength(0);

    // A malformed transaction ID is rejected beside the field, not on the server.
    await page.locator('#co-payment-phone').fill('01812345678');
    await page.locator('#co-payment-txn').fill('abc');
    await orderButton(page).click();
    await expect(page.getByText(/transaction ID does not look right/)).toBeVisible();
    expect(await (await request.get('/__mock/orders')).json()).toHaveLength(0);

    // A real one goes through, and the evidence reaches the order record.
    await page.locator('#co-payment-txn').fill('9fd8a1bc72');
    await orderButton(page).click();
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
    await fillDelivery(page, { phone: '01712845630' });
    await page.getByRole('radio', { name: 'Cash on Delivery (COD)' }).check();
    await expect(page.locator('#co-payment-txn')).toHaveCount(0);
    await orderButton(page).click();
    await expect(page).toHaveURL(/order-confirmed/);
    const orders = await (await request.get('/__mock/orders')).json();
    expect(orders[0].payment).toBe('cod');
    expect(orders[0].paymentTxnId).toBeNull();
  });

  test('phone field: quiet while typing, warns on blur, and a wrong number cannot be ordered with', async ({ page, request }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await fillDelivery(page);
    const phone = page.locator('#co-phone');
    const cannotOrder = async (message: string) => {
      await expect(page.getByText(message)).toBeVisible();
      await expect(phone).toHaveAttribute('aria-invalid', 'true');
      await orderButton(page).click();
      await expect(phone).toBeFocused();
      await expect(phone).toBeInViewport();
      expect(await (await request.get('/__mock/orders')).json()).toHaveLength(0);
    };

    // Nothing may be said while an incomplete number is still being typed —
    // accusing someone mid-entry is the failure mode we must avoid.
    await phone.fill('01712');
    await expect(page.getByText('Enter a valid 11-digit mobile number.')).toHaveCount(0);

    // On blur, an incomplete entry is a real error.
    await phone.blur();
    expect(await phone.getAttribute('aria-describedby')).toContain('co-phone-error');
    await cannotOrder('Enter a valid 11-digit mobile number.');

    // A complete but wrong number is judged immediately, without waiting for blur.
    await phone.fill('013333333333');
    await cannotOrder('Enter a valid 11-digit mobile number.');

    // A configured suspicious pattern gets the other required message.
    await phone.fill('01711111111');
    await cannotOrder('Orders cannot be placed with this number. Please check it or contact us for help.');

    // A paste in international form clears the warning without a spurious error, and nothing typed is lost.
    await phone.fill('+880 1712-845630');
    await expect(phone).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('Full address with thana', { exact: true })).toHaveValue('বাসা ১২, রোড ৩, ধানমন্ডি');
    await orderButton(page).click();
    await expect(page).toHaveURL(/order-confirmed/);
    expect((await (await request.get('/__mock/orders')).json())[0].phone).toBe('01712845630');
  });

  test('a server rejection the browser allowed stays inline, never a success page', async ({ page, request }) => {
    // A blacklist lives only on the server — the browser has no copy and will
    // happily accept this perfectly ordinary number. This is the real case
    // where the authoritative gate overrules the inline hint.
    await request.post('/__mock/blacklist', { data: { phone: '01712845630' } });

    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await fillDelivery(page, { phone: '01712845630' });

    // The browser sees nothing wrong.
    const attempts: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/orders.php') && r.method() === 'POST') attempts.push(r.url()); });
    await orderButton(page).click();

    // Same inline warning, still in checkout, no order created anywhere.
    await expect(page.getByText('Orders cannot be placed with this number. Please check it or contact us for help.')).toBeVisible();
    await expect(page.locator('#co-phone')).toHaveAttribute('aria-invalid', 'true');
    await expect(page).not.toHaveURL(/order-confirmed/);
    await expect(page.getByRole('heading', { name: 'We have received your order' })).toHaveCount(0);
    expect(await (await request.get('/__mock/orders')).json()).toHaveLength(0);

    // No Purchase analytics event fired for a rejected submission.
    expect(await dlCount(page, 'purchase')).toBe(0);

    // The same number is not sent again.
    await orderButton(page).click();
    await expect(page.locator('#co-phone')).toBeFocused();
    expect(attempts).toHaveLength(1);
  });

  test('an accepted order is unaffected by the gate', async ({ page, request }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await fillDelivery(page, { phone: '01712845630' });
    await orderButton(page).click();
    await expect(page).toHaveURL(/order-confirmed/);
    const orders = await (await request.get('/__mock/orders')).json();
    expect(orders).toHaveLength(1);
    expect(orders[0].phone).toBe('01712845630');
    expect(await dlCount(page, 'purchase')).toBe(0); // sent by the server on confirmation
    expect(await dlCount(page, 'order_placed')).toBe(1);
  });

  test('the typed city selects its delivery rate: Savar is caught as the sub-area without being asked', async ({ page, request }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await openSummary(page);
    const rates = shippingRates(page);
    await expect(rates.locator('label')).toHaveText([`Inside Dhaka${price(70)}`, `Dhaka sub-area${price(100)}`, `Outside Dhaka${price(130)}`]);

    for (const [city, area, charge] of [['Chattogram', 'Outside Dhaka', 130], ['Gazipur, Dhaka', 'Outside Dhaka', 130], ['Mirpur 10', 'Inside Dhaka', 70], ['keranigonj', 'Dhaka sub-area', 100], ['সিলেট', 'Outside Dhaka', 130], ['ঢাকা', 'Inside Dhaka', 70], ['Savar', 'Dhaka sub-area', 100]] as const) {
      await writeCity(page, city);
      await expect(chosenRate(page), city).toHaveText(`${area}${price(charge)}`);
      await expect(summaryLine(page, 'Shipping')).toHaveText(price(charge));
      await expect(summaryLine(page, 'Total')).toContainText(price(1150 + charge));
    }
    // The same three rows whatever the city, all open, and no list of towns to read.
    await expect(rates.locator('input:enabled')).toHaveCount(3);
    await expect(rates).not.toContainText('Ashulia');

    // The order says which town, in the area and once in the address the courier gets.
    await fillContact(page);
    await page.getByLabel('Full address with thana', { exact: true }).fill('House 7, College Road');
    await orderButton(page).click();
    await expect(page).toHaveURL(/order-confirmed/);
    await expect(page.getByText('Delivery in the Dhaka sub-area in 2–4 days').first()).toBeVisible();
    await expect(page.getByText('House 7, College Road, Savar, Dhaka').first()).toBeVisible();
    const [order] = await (await request.get('/__mock/orders')).json();
    expect(order).toMatchObject({ district: 'ঢাকা', area: 'savar-dhaka', deliveryZone: 'sub_dhaka', delivery: 100, address: 'House 7, College Road, Savar' });
  });

  test('the customer picks the rate: neither the city nor the address changes it afterwards', async ({ page, request }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await openSummary(page);
    // What the owner ran into: "Dhaka" as the city, a town elsewhere in the address.
    await fillDelivery(page, { city: 'Dhaka', address: 'Malotinagar bogura' });
    await expect(chosenRate(page)).toHaveText(`Inside Dhaka${price(70)}`);
    await expect(shippingRates(page).locator('input:enabled')).toHaveCount(3);

    for (const [area, charge] of [['Dhaka sub-area', 100], ['Outside Dhaka', 130], ['Inside Dhaka', 70], ['Dhaka sub-area', 100]] as const) {
      await page.getByText(area, { exact: true }).click();
      await expect(chosenRate(page)).toHaveText(`${area}${price(charge)}`);
      await expect(summaryLine(page, 'Total')).toContainText(price(1150 + charge));
    }
    await writeCity(page, 'Rajshahi');
    await expect(chosenRate(page)).toHaveText(`Dhaka sub-area${price(100)}`);

    // Even a cheaper one than the city has: what the page says is what is charged.
    await page.getByText('Inside Dhaka', { exact: true }).click();
    await orderButton(page).click();
    await expect(page).toHaveURL(/order-confirmed/);
    expect((await (await request.get('/__mock/orders')).json())[0]).toMatchObject({ delivery: 70, total: 1220, deliveryZone: 'inside_dhaka', address: 'Malotinagar bogura, Rajshahi' });
  });

  test('an iPhone keeps the City field focused while a rate is tapped: the tap counts all the same', async ({ page }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await page.locator('#co-city').pressSequentially('Kalibari');
    await page.getByRole('radio', { name: /^Outside Dhaka/ }).evaluate((radio: HTMLInputElement) => radio.click()); // no focus moves
    await expect(page.locator('#co-city')).toBeFocused();
    await expect(chosenRate(page)).toHaveText(`Outside Dhaka${price(130)}`);
  });

  test('a city we do not know: the customer picks the rate before ordering', async ({ page, request }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await openSummary(page);
    // While it is being typed nothing jumps; the question comes when the field is left.
    await page.locator('#co-city').pressSequentially('Kali');
    await expect(chosenRate(page)).toHaveText(`Inside Dhaka${price(70)}`);
    await fillDelivery(page, { city: 'Kalibari', address: 'House 5' });
    await expect(chosenRate(page)).toHaveCount(0);
    await expect(page.getByText('Please choose the option for your area.')).toBeVisible();
    await expect(summaryLine(page, 'Shipping')).toHaveText('Choose a shipping method');
    await orderButton(page).click();
    await expect(page.getByText('Please choose a shipping method', { exact: true })).toBeVisible();
    await expect(page.locator('#co-shipping')).toBeFocused();
    expect(await (await request.get('/__mock/orders')).json()).toHaveLength(0);

    await page.getByText('Outside Dhaka', { exact: true }).click();
    await expect(summaryLine(page, 'Total')).toContainText(price(1150 + 130));
    await orderButton(page).click();
    await expect(page).toHaveURL(/order-confirmed/);
    expect((await (await request.get('/__mock/orders')).json())[0]).toMatchObject({ delivery: 130, district: 'Kalibari', address: 'House 5' });
    await expect(page.getByText('House 5, Kalibari', { exact: true })).toBeVisible();
  });

  test('Enter in the City field never orders at another price than shown', async ({ page, request }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await openSummary(page);
    await fillDelivery(page);
    await expect(chosenRate(page)).toHaveText(`Inside Dhaka${price(70)}`);

    // A misspelled city is only judged when the field is left, so Enter first shows its rate.
    await page.locator('#co-city').fill('Mymensinghh');
    await page.locator('#co-city').press('Enter');
    await expect(page.getByText('The delivery charge follows your city. Please check the new total, then complete the order.')).toBeVisible();
    await expect(summaryLine(page, 'Total')).toContainText(price(1150 + 130));
    expect(await (await request.get('/__mock/orders')).json()).toHaveLength(0);
    await orderButton(page).click();
    await expect(page).toHaveURL(/order-confirmed/);
    expect((await (await request.get('/__mock/orders')).json())[0]).toMatchObject({ delivery: 130, district: 'ময়মনসিংহ' });
  });

  test('the city survives leaving the checkout, and a dearer cart is delivered free', async ({ page, request }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await fillDelivery(page, { address: 'বাসা ৭, কলেজ রোড, সাভার', city: 'Savar' });
    await expect(chosenRate(page)).toHaveText(`Dhaka sub-area${price(100)}`);

    await addViaProductPage(page, 'portable-bluetooth-speaker');
    await page.goto('/checkout');
    await openSummary(page);
    await expect(page.locator('#co-city')).toHaveValue('Savar');
    await expect(chosenRate(page)).toHaveText('Dhaka sub-areaFree');
    await expect(summaryLine(page, 'Shipping')).toHaveText('Free');
    await orderButton(page).click();
    await expect(page).toHaveURL(/order-confirmed/);
    const orders = await (await request.get('/__mock/orders')).json();
    // The town the customer had already written is not repeated.
    expect(orders[0]).toMatchObject({ district: 'ঢাকা', deliveryZone: 'sub_dhaka', delivery: 0, address: 'বাসা ৭, কলেজ রোড, সাভার' });
    // The thank-you page is English throughout (owner's decision); only what the shop or the customer wrote may be Bangla.
    await expect(page.getByText('Delivery in the Dhaka sub-area in 2–4 days').first()).toBeVisible();
  });

  test('a failed order keeps the customer’s details and explains what happened', async ({ page, request }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await fillDelivery(page, { address: 'FAIL টেস্ট ঠিকানা' });
    await orderButton(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'We could not place your order' })).toBeVisible();
    await expect(page).toHaveURL(/\/checkout/);
    await expect(page.getByLabel('First name (optional)', { exact: true })).toHaveValue('টেস্ট');
    await expect(page.getByLabel('Full address with thana', { exact: true })).toHaveValue('FAIL টেস্ট ঠিকানা');
    expect(await (await request.get('/__mock/orders')).json()).toHaveLength(0);
  });

  test('Buy Now: its own route, back returns to the product, kept input and a completed order', async ({ page, request }) => {
    // Buy Now was a bottom sheet; it is now a route, so the focus-trap, Escape
    // and body-lock assertions this test used to make no longer have a subject.
    // Back navigation and draft survival are the route-era equivalents.
    await page.goto('/product/premium-wireless-earbuds');
    await page.getByRole('button', { name: 'Buy Now', exact: true }).click();
    await expect(page).toHaveURL(/\/checkout\?mode=buynow/);
    await openSummary(page);
    await expect(page.locator('aside li')).toHaveCount(1);
    await expect.poll(() => page.locator('aside img').first().evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);

    await page.getByLabel('First name (optional)', { exact: true }).fill('রহিম');
    await page.goBack();
    await expect(page).toHaveURL(/\/product\/premium-wireless-earbuds/);

    await page.getByRole('button', { name: 'Buy Now', exact: true }).click();
    await expect(page.getByLabel('First name (optional)', { exact: true })).toHaveValue('রহিম');
    await fillDelivery(page, { phone: '01712845630' });
    await orderButton(page).click();
    await expect(page).toHaveURL(/order-confirmed/);
    const orders = await (await request.get('/__mock/orders')).json();
    expect(orders).toHaveLength(1);
    expect(orders[0].total).toBe(1450 + 70);
    // Buy Now never touched the cart.
    await page.goto('/cart');
    await expect(page.getByText('Your cart is empty')).toBeVisible();
  });

  test('the order form inside a product page: no order without a size, then it goes through from there', async ({ page, request }) => {
    await page.route('**/api/products.php*', async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replaceAll('"slug":"cotton-casual-tshirt"', '"inline_checkout":1,"slug":"cotton-casual-tshirt"');
      await route.fulfill({ response, body });
    });
    await page.goto('/product/cotton-casual-tshirt');
    await expect(page.getByRole('heading', { name: 'Order this product here' })).toBeVisible();
    await fillDelivery(page, { city: 'Savar' });
    await expect(chosenRate(page)).toContainText('৳100');
    await orderButton(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Size' })).toBeInViewport();
    expect(await (await request.get('/__mock/orders')).json()).toHaveLength(0);

    await page.getByRole('button', { name: 'XL', exact: true }).click();
    await page.getByRole('button', { name: 'সাদা', exact: true }).click();
    await expect(page.getByLabel('City', { exact: true })).toHaveValue('Savar');
    await orderButton(page).click();
    await expect(page).toHaveURL(/order-confirmed/);
    const [order] = await (await request.get('/__mock/orders')).json();
    expect(order).toMatchObject({ deliveryZone: 'sub_dhaka', delivery: 100 });
    expect(order.items[0].variant).toContain('XL');
  });

  test('Buy Now: a cart left in the background cannot pay for its delivery', async ({ page, request }) => {
    // ৳6,900 sitting in the cart — past the ৳3,000 free-delivery threshold, and nothing to do with
    // the order about to be placed. orders.php prices the lines actually submitted, so a page that
    // counted the cart would show free delivery and charge for it.
    await addViaProductPage(page, 'portable-bluetooth-speaker');

    await page.goto('/product/led-desk-lamp');
    await page.getByRole('button', { name: 'Buy Now', exact: true }).click();
    await expect(page).toHaveURL(/\/checkout\?mode=buynow/);
    await openSummary(page);
    await expect(page.locator('aside li')).toHaveCount(1);
    await fillDelivery(page, { phone: '01712845630' });
    await expect(summaryLine(page, 'Shipping')).toHaveText(price(70));
    await expect(summaryLine(page, 'Total')).toContainText(price(1150 + 70));

    await orderButton(page).click();
    await expect(page).toHaveURL(/order-confirmed/);
    const orders = await (await request.get('/__mock/orders')).json();
    expect(orders).toHaveLength(1);
    expect(orders[0].items).toHaveLength(1);
    expect(orders[0].total).toBe(1150 + 70);

    // And the cart it was never part of is still exactly as it was.
    await page.goto('/cart');
    await expect(page.getByText(price(6900)).filter({ visible: true }).first()).toBeVisible();
  });

  test('shop filters live in the URL and survive going back from a product', async ({ page, isMobile }) => {
    test.skip(isMobile, 'desktop sidebar filters');
    await page.goto('/shop');
    await page.getByRole('checkbox', { name: 'In stock only' }).first().check();
    await expect(page).toHaveURL(/stock=1/);
    await expect(page.getByRole('heading', { name: /ল্যাপটপ ব্যাকপ্যাক/ })).toHaveCount(0);
    await page.getByLabel('Sort by').filter({ visible: true }).selectOption('price_asc');
    await expect(page).toHaveURL(/sort=price_asc/);
    await page.getByRole('heading', { name: /স্টেইনলেস স্টিল পানির বোতল/ }).getByRole('link').click();
    await expect(page).toHaveURL(/stainless-steel-water-bottle/);
    await page.goBack();
    await expect(page).toHaveURL(/sort=price_asc/);
    await expect(page.getByRole('checkbox', { name: 'In stock only' }).first()).toBeChecked();
    await page.getByRole('button', { name: 'Clear all filters' }).click();
    await expect(page).not.toHaveURL(/stock=1/);
  });

  test('mobile filter sheet opens as a dialog and closes with Escape', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone layout only');
    await page.goto('/shop');
    await page.getByRole('button', { name: /Filter/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Filter' });
    await expect(sheet).toBeVisible();
    await sheet.getByLabel('In stock only').check();
    await expect(page).toHaveURL(/stock=1/);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  });

  test('opening a product does not count as reading the page to its end', async ({ page }) => {
    // Google Analytics' scroll listener, behaving as the real one was seen to: it compares the deepest
    // point of the page being left with the height of whatever is on screen after the jump to the top.
    await page.addInitScript(() => {
      const read: string[] = []; let deepest = 0;
      (window as unknown as { __read: string[] }).__read = read;
      addEventListener('scroll', () => {
        deepest = Math.max(deepest, scrollY + innerHeight);
        const height = document.documentElement.scrollHeight;
        if (deepest >= height * 0.9) read.push(`${location.pathname}: ${Math.round(deepest)} of ${height}px`);
      }, { passive: true });
      const push = history.pushState;
      history.pushState = function (...args) { push.apply(this, args); setTimeout(() => { deepest = 0; }, 200); };
    });
    const read = () => page.evaluate(() => (window as unknown as { __read: string[] }).__read);
    await page.goto('/shop');
    const product = page.locator('main a[href^="/product/"]').first();
    await product.waitFor();
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight * 0.75 - innerHeight, behavior: 'instant' }));
    await page.waitForTimeout(300);
    expect(await read(), 'three quarters of the page is not its end').toEqual([]);
    await product.evaluate((a: HTMLElement) => a.click());
    await expect(page).toHaveURL(/\/product\//);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await read()).toEqual([]);
    expect(await page.evaluate(() => Math.round(scrollY))).toBe(0);
    // The extra height is gone again a second later.
    await expect.poll(() => page.evaluate(() => document.documentElement.style.minHeight)).toBe('');
  });

  test('order tracking: a phone number lists orders without their IDs, the ID opens the details', async ({ page, request }) => {
    const placed = await request.post('/api/orders.php', {
      data: {
        customerName: 'টেস্ট গ্রাহক', customerPhone: '01712845630', district: 'ঢাকা', address: 'বাসা ১',
        items: [{ productId: '103', productName: 'x', quantity: 1, price: 1 }], payment: 'cod',
      },
    });
    const { orderId } = await placed.json();
    await page.goto('/track-order');
    await page.getByLabel('Mobile number').fill('+880 1712-845630');
    await page.getByRole('button', { name: 'Find order' }).click();
    await expect(page.getByText(/1 order found/)).toBeVisible();
    await expect(page.getByText(orderId)).toHaveCount(0);
    await page.getByLabel(/Order ID/).fill(orderId);
    await page.getByRole('button', { name: 'Find order' }).click();
    await expect(page.getByText('Status: Pending')).toBeVisible();
    await expect(page.getByText(price(2490 + 70)).first()).toBeVisible();
    // Order numbers can be guessed, so the details stay masked until an SMS login.
    await expect(page.getByText('টেস্ট গ্রাহক')).toHaveCount(0);
    await expect(page.getByText('ট••• গ•••')).toBeVisible();
    // Clarity records this page: whatever stands in the order stays out of the recording.
    await expect(page.locator('[data-clarity-mask="True"]').getByText('01712845630')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Print invoice' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Log in by SMS to see everything' }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByLabel('Mobile number')).toHaveValue('01712845630');
  });
});
