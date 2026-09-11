/**
 * Captures review screenshots + a few objective measurements for one build.
 *
 *   node e2e/scripts/capture.mjs --base http://127.0.0.1:4181 --out <dir> [--live]
 *
 * --live limits the run to read-only public pages (used against production to
 * document the reported issues). It never adds to cart or submits anything there.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://127.0.0.1:4180').replace(/\/$/, '');
const out = path.resolve(arg('out', 'screenshots'));
const live = process.argv.includes('--live');
fs.mkdirSync(out, { recursive: true });

const viewports = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(base + '/'); if (r.ok) return; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server not reachable: ${base}`);
}

function toCartProduct(p) {
  const images = (Array.isArray(p.images) ? p.images : []).map((u) => (u.startsWith('/') || u.startsWith('http') ? u : `/${u}`));
  return {
    id: String(p.id), name: p.name, slug: p.slug, description: p.description || '',
    price: Number(p.price), originalPrice: p.original_price != null ? Number(p.original_price) : undefined,
    images: images.length ? images : ['/placeholder.svg'], media: [], category: p.category, categorySlug: p.category_slug,
    stock: Number(p.stock), isFeatured: false, isTrending: false, isBestSeller: false, isNewArrival: false,
    isFlashSale: false, rating: 0, reviewCount: 0, tags: [], variants: p.variants || undefined, createdAt: '', updatedAt: '',
  };
}

async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  // Trigger lazy sections, then return to top.
  await page.evaluate(async () => {
    const step = window.innerHeight * 0.8;
    for (let y = 0; y < document.body.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 120));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(700);
}

async function measure(page) {
  return page.evaluate(() => {
    const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
    const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
    const buttons = [...document.querySelectorAll('button, a')].filter(visible);
    const byText = (re) => buttons.filter((b) => re.test(b.textContent || '')).map((b) => ({ text: (b.textContent || '').trim().slice(0, 40), ...box(b) }));
    const header = document.querySelector('header');
    const logo = header?.querySelector('img');
    const wa = [...document.querySelectorAll('a[href*="wa.me"], a[href*="whatsapp"]')].map((a) => a.getAttribute('href'));
    return {
      url: location.pathname,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      logo: logo ? { ...box(logo), src: logo.getAttribute('src') } : null,
      addToCart: byText(/কার্টে যোগ|Add to Cart/i),
      buyNow: byText(/এখনই কিনুন|Buy Now/i),
      whatsappLinks: [...new Set(wa)],
      reviewMentions: [...document.querySelectorAll('main *')].filter((e) => e.children.length === 0 && /রিভিউ|reviews?/i.test(e.textContent || '') && /\d/.test(e.textContent || '')).map((e) => (e.textContent || '').trim()).slice(0, 8),
    };
  });
}

async function run() {
  await waitForServer();
  const browser = await chromium.launch({ channel: 'chrome' });
  const report = {};

  let cart = null;
  if (!live) {
    const r = await fetch(`${base}/api/products.php?slug=premium-wireless-earbuds`);
    const j = await r.json();
    const r2 = await fetch(`${base}/api/products.php?slug=cotton-casual-tshirt`);
    const j2 = await r2.json();
    cart = [
      { product: toCartProduct(j.data[0]), quantity: 1 },
      { product: toCartProduct(j2.data[0]), quantity: 2, selectedVariant: { size: 'M', color: 'সাদা' } },
    ];
  }

  for (const [vpName, vp] of Object.entries(viewports)) {
    const context = await browser.newContext({ ...vp, locale: 'bn-BD' });
    await context.addInitScript((c) => {
      try {
        localStorage.setItem('imegamart_cookie_consent', 'declined');
        if (c) localStorage.setItem('imegamart_cart', JSON.stringify(c));
      } catch { /* ignore */ }
    }, cart);
    const page = await context.newPage();
    const shot = async (name, full = false) => {
      await page.screenshot({ path: path.join(out, `${vpName}-${name}.png`), fullPage: full });
    };

    const routes = live
      ? [['home', '/'], ['product-led-desk-lamp', '/product/led-desk-lamp'], ['product-earbuds', '/product/premium-wireless-earbuds'], ['shop', '/shop']]
      : [['home', '/'], ['shop', '/shop'], ['product-earbuds', '/product/premium-wireless-earbuds'], ['product-led-desk-lamp', '/product/led-desk-lamp'], ['cart', '/cart'], ['checkout', '/checkout'], ['contact', '/contact'], ['track-order', '/track-order']];

    for (const [name, route] of routes) {
      await page.goto(base + route, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await shot(name);
      if (['home', 'shop', 'product-earbuds'].includes(name)) await shot(`${name}-full`, true);
      report[`${vpName}:${name}`] = await measure(page);
    }

    // Quick checkout overlay from the product page.
    await page.goto(base + '/product/premium-wireless-earbuds', { waitUntil: 'domcontentloaded' });
    await settle(page);
    const buy = page.getByRole('button', { name: /এখনই কিনুন|Buy Now/ }).first();
    if (await buy.isVisible().catch(() => false)) {
      await buy.click();
      await page.waitForTimeout(900);
      await shot('quick-checkout');
      report[`${vpName}:quick-checkout`] = await page.evaluate(() => {
        const dlg = document.querySelector('[role="dialog"]');
        const imgs = dlg ? [...dlg.querySelectorAll('img')]
          .filter((i) => !(i.getAttribute('src') || '').startsWith('data:'))
          .map((i) => ({ src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0 })) : [];
        return { dialog: Boolean(dlg), images: imgs, activeElementInDialog: Boolean(dlg && dlg.contains(document.activeElement)) };
      });
    }
    await context.close();
  }

  await browser.close();
  fs.writeFileSync(path.join(out, 'measurements.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

run().catch((e) => { console.error(e); process.exit(1); });
