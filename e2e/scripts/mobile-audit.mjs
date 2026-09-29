/**
 * Responsive audit of the product → checkout journey (Chromium emulation, not a
 * physical phone). For each width it opens home, shop, a product, a 2-item cart,
 * the checkout and Quick Checkout (long Bangla name/address, method switching)
 * and records objective findings plus screenshots.
 *
 *   node e2e/scripts/mobile-audit.mjs --base http://localhost:8090 --out <dir> [--prefix before]
 *
 * Findings per page: horizontal overflow and the elements causing it, visible
 * controls smaller than 24 px, primary actions covered by floating widgets,
 * console errors, page errors and failed requests. Read-only except for the
 * browser's own localStorage (cart seed); it never submits an order.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://localhost:8090').replace(/\/$/, '');
const out = path.resolve(arg('out', 'mobile-audit'));
const prefix = arg('prefix', 'shot');
const widths = (arg('widths', '320,360,390,430,768,1366')).split(',').map(Number);
fs.mkdirSync(out, { recursive: true });

async function cartSeed() {
  const get = async (slug) => (await (await fetch(`${base}/api/products.php?slug=${slug}`)).json()).data[0];
  const toItem = (p, quantity, selectedVariant) => ({
    product: {
      id: String(p.id), name: p.name, slug: p.slug, description: '', price: Number(p.price),
      images: (p.images || []).map((u) => (u.startsWith('/') || u.startsWith('http') ? u : `/${u}`)), media: [],
      category: p.category, categorySlug: p.category_slug, stock: Number(p.stock), isFeatured: false, isTrending: false,
      isBestSeller: false, isNewArrival: false, isFlashSale: false, rating: 0, reviewCount: 0, tags: [], createdAt: '', updatedAt: '',
    },
    quantity, ...(selectedVariant ? { selectedVariant } : {}),
  });
  return [toItem(await get('premium-wireless-earbuds'), 1), toItem(await get('led-desk-lamp'), 2)];
}

function pageFindings() {
  const vw = document.documentElement.clientWidth;
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0; };
  const inScroller = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true; } return false; };
  const label = (el) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className ? '.' + el.className.split(/\s+/).slice(0, 3).join('.') : ''}`.slice(0, 90);
  const overflowing = [...document.querySelectorAll('body *')].filter((el) => visible(el) && !inScroller(el) && el.getBoundingClientRect().right > vw + 1).slice(0, 6).map(label);
  const srOnly = (el) => el.closest('.sr-only') || (el.getBoundingClientRect().width <= 1 && el.getBoundingClientRect().height <= 1);
  const small = [...document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, [role=button]')]
    .filter((el) => visible(el) && !srOnly(el) && !el.closest('[aria-hidden="true"]'))
    .filter((el) => { const r = el.getBoundingClientRect(); return (r.width < 24 || r.height < 24) && !['radio', 'checkbox'].includes(el.type); })
    .map((el) => `${label(el)} ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`).slice(0, 8);
  const floating = [...document.querySelectorAll('a[href*="wa.me"], a[href*="whatsapp"]')].filter(visible).filter((el) => getComputedStyle(el).position === 'fixed' || getComputedStyle(el.parentElement).position === 'fixed');
  const primary = [...document.querySelectorAll('button, a')].filter(visible).filter((b) => /অর্ডার নিশ্চিত|এখনই কিনুন|কার্টে যোগ|চেকআউট|পেমেন্টসহ/.test(b.textContent || ''));
  const hit = (a, b) => { const r1 = a.getBoundingClientRect(); const r2 = b.getBoundingClientRect(); return r1.left < r2.right && r2.left < r1.right && r1.top < r2.bottom && r2.top < r1.bottom; };
  const covered = [];
  for (const f of floating) for (const p of primary) if (hit(f, p)) covered.push((p.textContent || '').trim().slice(0, 30));
  const fontTooSmall = [...document.querySelectorAll('input:not([type=radio]):not([type=checkbox]):not([tabindex="-1"]), select, textarea')].filter(visible).filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).length;
  const brokenImages = [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.getAttribute('src') && !i.getAttribute('src').startsWith('data:')).map((i) => i.getAttribute('src')).slice(0, 5);
  return { overflowX: document.documentElement.scrollWidth - vw, overflowing, small, covered: [...new Set(covered)], fontTooSmall, brokenImages };
}

async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight * 0.8) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 80)); }
    window.scrollTo(0, 0);
  });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(400);
}

const cart = await cartSeed();
const browser = await chromium.launch({ channel: 'chrome' });
const report = {};
const longName = 'মোহাম্মদ আব্দুল্লাহ আল মামুন চৌধুরী রহমান খান সিদ্দিকী';
const longAddress = 'বাসা ১২৩/এ, রোড ৪৫, সেক্টর ১০, উত্তরা মডেল টাউন, ঢাকা ১২৩০ — মসজিদের পাশের গলি, তিন তলা, বাম দিকের ফ্ল্যাট, গেটে দারোয়ানকে বলবেন';

for (const w of widths) {
  const mobile = w < 800;
  const context = await browser.newContext({ viewport: { width: w, height: mobile ? 800 : 900 }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, locale: 'bn-BD' });
  await context.addInitScript((c) => {
    try { localStorage.setItem('imegamart_cookie_consent', 'declined'); localStorage.setItem('imegamart_cart', JSON.stringify(c)); } catch { /* ignore */ }
  }, cart);
  const page = await context.newPage();
  const problems = { console: [], pageErrors: [], failed: [] };
  page.on('console', (m) => { if (m.type() === 'error') problems.console.push(m.text().slice(0, 160)); });
  page.on('pageerror', (e) => problems.pageErrors.push(String(e).slice(0, 160)));
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/api/auth') && !r.url().includes('customer-auth')) problems.failed.push(`${r.status()} ${r.url().replace(base, '')}`); });

  for (const [name, route] of [['home', '/'], ['shop', '/shop'], ['product', '/product/premium-wireless-earbuds'], ['cart', '/cart'], ['checkout', '/checkout']]) {
    await page.goto(base + route, { waitUntil: 'domcontentloaded' });
    await settle(page);
    await page.screenshot({ path: path.join(out, `${prefix}-${w}-${name}.png`), fullPage: name === 'checkout' || name === 'product' });
    report[`${w}:${name}`] = await page.evaluate(pageFindings);
  }

  // Quick Checkout with long input, validation and method switching.
  await page.goto(base + '/product/premium-wireless-earbuds', { waitUntil: 'domcontentloaded' });
  await settle(page);
  await page.getByRole('button', { name: 'এখনই কিনুন', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'দ্রুত অর্ডার' });
  await dialog.waitFor();
  await dialog.getByLabel('পূর্ণ নাম', { exact: true }).fill(longName);
  await dialog.getByLabel('মোবাইল নম্বর', { exact: true }).fill('01715839274');
  await dialog.getByLabel('জেলা', { exact: true }).selectOption({ index: 1 });
  const address = dialog.getByLabel('সম্পূর্ণ ঠিকানা', { exact: true });
  await address.fill(longAddress);
  const radios = dialog.locator('input[type=radio]:not([disabled])');
  const n = await radios.count();
  for (let i = n - 1; i >= 0; i--) await radios.nth(i).check();
  await address.focus();
  const qc = await page.evaluate(() => {
    const d = document.querySelector('[role="dialog"]');
    const addr = document.activeElement;
    const footer = d?.querySelector('footer');
    const a = addr?.getBoundingClientRect(); const f = footer && getComputedStyle(footer).display !== 'none' ? footer.getBoundingClientRect() : null;
    return {
      bodyLocked: document.body.classList.contains('modal-open'),
      dialogOverflowX: d ? d.scrollWidth - d.clientWidth : null,
      focusedCoveredByFooter: Boolean(a && f && a.bottom > f.top + 1 && a.top < f.bottom),
      name: (document.getElementById('bn-name') || {}).value?.length || 0,
    };
  });
  report[`${w}:quick-checkout`] = { ...(await page.evaluate(pageFindings)), ...qc };
  await page.screenshot({ path: path.join(out, `${prefix}-${w}-quick-checkout.png`) });
  await page.keyboard.press('Escape');
  report[`${w}:quick-checkout`].closedUnlocked = await page.evaluate(() => !document.body.classList.contains('modal-open'));
  report[`${w}:problems`] = { console: [...new Set(problems.console)].slice(0, 8), pageErrors: problems.pageErrors.slice(0, 5), failed: [...new Set(problems.failed)].slice(0, 8) };
  await context.close();
}
await browser.close();
fs.writeFileSync(path.join(out, `${prefix}-report.json`), JSON.stringify(report, null, 2));
const summary = Object.fromEntries(Object.entries(report).filter(([, v]) => {
  if ('console' in v) return v.console.length || v.pageErrors.length || v.failed.length;
  return v.overflowX > 0 || v.overflowing?.length || v.small?.length || v.covered?.length || v.fontTooSmall || v.brokenImages?.length || v.focusedCoveredByFooter || v.dialogOverflowX > 0 || v.closedUnlocked === false;
}));
console.log(JSON.stringify(summary, null, 1));
