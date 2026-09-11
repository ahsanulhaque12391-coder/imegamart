import { test, expect, type Page } from '@playwright/test';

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

async function fillDelivery(page: Page, scope: Page | ReturnType<Page['getByRole']>, opts: { district: string; address?: string }) {
  await scope.getByLabel('পূর্ণ নাম', { exact: true }).fill('টেস্ট গ্রাহক');
  await scope.getByLabel('মোবাইল নম্বর', { exact: true }).fill('০১৭১২৩৪৫৬৭৮');
  await scope.getByLabel('জেলা', { exact: true }).selectOption(opts.district);
  await scope.getByLabel('সম্পূর্ণ ঠিকানা', { exact: true }).fill(opts.address ?? 'বাসা ১২, রোড ৩, ধানমন্ডি');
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
    await expect(cats.getByRole('link', { name: /ইলেকট্রনিক্স/ })).toContainText(`${bn.format(3)}টি পণ্য`);
    await expect(cats.getByRole('link', { name: /গ্রোসারি/ })).toHaveCount(0);
    await page.goto('/shop');
    await expect(page.getByText(`${bn.format(9)}টি পণ্য`)).toBeVisible();
  });

  test('no viewer counters or invented purchase popups, even after waiting', async ({ page }) => {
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
    await expect(page.getByRole('radio', { name: /Nagad/ })).toHaveCount(0);

    await page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).click();
    await expect(page.getByText('আপনার নাম লিখুন')).toBeVisible();
    await expect(page.getByText('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন (01XXXXXXXXX)')).toBeVisible();
    await expect(page.locator('#co-name')).toBeFocused();

    await fillDelivery(page, page, { district: 'ঢাকা' });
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
    expect(orders[0].phone).toBe('01712345678');
    await expect(page.getByText(payable).first()).toBeVisible();
    expect(await dlCount(page, 'purchase')).toBe(1);
  });

  test('delivery rules follow settings: outside Dhaka and free-delivery threshold', async ({ page }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await page.getByLabel('জেলা', { exact: true }).selectOption('চট্টগ্রাম');
    await expect(page.getByText('ডেলিভারি (ঢাকার বাইরে)').first()).toBeVisible();
    await expect(page.getByText(price(130)).first()).toBeVisible();
    await addViaProductPage(page, 'portable-bluetooth-speaker');
    await page.goto('/checkout');
    await expect(page.getByLabel('জেলা', { exact: true })).toHaveValue('চট্টগ্রাম');
    await expect(page.getByText('ফ্রি').first()).toBeVisible();
  });

  test('a failed order keeps the customer’s details and explains what happened', async ({ page, request }) => {
    await addViaProductPage(page, 'led-desk-lamp');
    await page.goto('/checkout');
    await fillDelivery(page, page, { district: 'ঢাকা', address: 'FAIL টেস্ট ঠিকানা' });
    await page.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'অর্ডার তৈরি করতে সমস্যা হয়েছে' })).toBeVisible();
    await expect(page).toHaveURL(/\/checkout/);
    await expect(page.getByLabel('পূর্ণ নাম', { exact: true })).toHaveValue('টেস্ট গ্রাহক');
    expect(await (await request.get('/__mock/orders')).json()).toHaveLength(0);
  });

  test('quick checkout: focus, Escape, scroll lock, kept input and a completed order', async ({ page, isMobile, request }) => {
    await page.goto('/product/premium-wireless-earbuds');
    const trigger = page.getByRole('button', { name: 'এখনই কিনুন', exact: true });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: 'দ্রুত অর্ডার' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'দ্রুত অর্ডার' })).toBeFocused();
    await expect(page.locator('body')).toHaveClass(/modal-open/);
    await expect.poll(() => dialog.locator('img').first().evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);

    await dialog.getByLabel('পূর্ণ নাম', { exact: true }).fill('রহিম');
    if (!isMobile) {
      for (let i = 0; i < 20; i++) {
        await page.keyboard.press('Tab');
        expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
      }
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('body')).not.toHaveClass(/modal-open/);
    if (!isMobile) await expect(trigger).toBeFocused();

    await trigger.click();
    const again = page.getByRole('dialog', { name: 'দ্রুত অর্ডার' });
    await expect(again.getByLabel('পূর্ণ নাম', { exact: true })).toHaveValue('রহিম');
    await fillDelivery(page, again, { district: 'ঢাকা' });
    await again.getByRole('button', { name: 'অর্ডার নিশ্চিত করুন' }).click();
    await expect(page).toHaveURL(/order-confirmed/);
    const orders = await (await request.get('/__mock/orders')).json();
    expect(orders).toHaveLength(1);
    expect(orders[0].total).toBe(1450 + 70);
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
        customerName: 'টেস্ট গ্রাহক', customerPhone: '01712345678', district: 'ঢাকা', address: 'বাসা ১',
        items: [{ productId: '103', productName: 'x', quantity: 1, price: 1 }], payment: 'cod',
      },
    });
    await page.goto('/track-order');
    await page.getByLabel('মোবাইল নম্বর').fill('+880 1712-345678');
    await page.getByRole('button', { name: 'অর্ডার খুঁজুন' }).click();
    await page.getByRole('button', { name: /#IM/ }).first().click();
    await expect(page.getByText('স্ট্যাটাস: অপেক্ষমাণ')).toBeVisible();
    await expect(page.getByText(price(2490 + 70)).first()).toBeVisible();
  });
});
