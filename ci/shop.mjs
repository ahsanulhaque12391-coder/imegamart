import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const OUT = process.argv[2]; const B = 'http://127.0.0.1';
const sql = (q) => execFileSync('docker', ['exec', 'db', 'mariadb', '-uroot', '--default-character-set=utf8mb4', 'imegamart_local', '-N', '-e', q]).toString().trim();
let bad = 0; const check = (ok, what) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const browser = await chromium.launch({ channel: 'chrome' });
const phone = (w, h = 780) => ({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const desk = { viewport: { width: 1280, height: 900 } };
const watch = (page, errs) => { page.on('pageerror', (e) => errs.push(String(e).slice(0, 160))); page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(B)) errs.push(`${r.status()} ${r.url().slice(B.length)}`); }); };
const open = new Map(); const follow = (page) => { const s = new Set(); open.set(page, s); page.on('request', (r) => s.add(r.url())); for (const e of ['requestfinished', 'requestfailed']) page.on(e, (r) => s.delete(r.url())); };
const quiet = async (page, where) => { await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => { bad++; console.log(`FAIL ${where}: still loading ${[...open.get(page)].slice(0, 5).join(' , ') || '(nothing named)'}`); }); };
const cut = (page) => page.evaluate(() => {
  const vw = document.documentElement.clientWidth;
  return [...document.querySelectorAll('body *')].filter((el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.right <= vw + 1) return false;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (['auto', 'scroll', 'hidden', 'clip'].includes(getComputedStyle(p).overflowX) && !p.className.includes?.('overflow-x-clip')) return false;
    return true;
  }).slice(0, 3).map((el) => `${el.tagName}.${String(el.className).slice(0, 60)}`);
});
const bangla = (text) => text.split('\n').filter((l) => /[\u0985-\u09b9\u09be-\u09cc]/.test(l));
const button = (page) => page.locator('#checkout-form button[type="submit"], button[form="checkout-form"]').filter({ visible: true });

// ── three orders ──
const ctx = await browser.newContext(phone(360, 760));
async function order({ slug, tel, district, area, address, shots }) {
  sql('DELETE FROM order_guard_attempts');
  const page = await ctx.newPage(); const errs = []; watch(page, errs);
  await page.goto(`${B}/product/${slug}`); await page.getByRole('button', { name: 'Buy Now', exact: true }).first().click();
  await page.waitForURL('**/checkout**'); await page.locator('#co-phone').fill(tel);
  await page.locator('#co-firstName').fill('Rahima'); await page.locator('#co-lastName').fill('Khatun'); await page.locator('#co-address').fill(address);
  await page.locator('#co-district').selectOption({ label: district }); await page.waitForTimeout(400);
  const cards = async () => (await page.locator('input[name="co-zone"]').evaluateAll((els) => els.map((i) => `${i.closest('label').innerText.replace(/\n+/g, ' ')}${i.checked ? ' [chosen]' : ''}`))).join(' / ');
  console.log(`-- ${district}${area ? ` (${area})` : ''}: ${await cards()}`);
  if (area) {
    const before = Number(sql('SELECT COUNT(*) FROM orders'));
    await button(page).click(); await page.waitForTimeout(700);
    check(await page.getByText('Please choose a delivery area', { exact: true }).isVisible() && Number(sql('SELECT COUNT(*) FROM orders')) === before, 'without a choice the order is stopped');
    if (shots) { const y = await page.locator('#co-district').evaluate((e) => e.getBoundingClientRect().top + scrollY); }
    await page.locator(`label[for="co-zone-${area}"]`).click(); await page.waitForTimeout(300);
  }
  if (shots) await shots.picked?.(page);
  await button(page).click(); await page.waitForURL('**/order-confirmed**'); await page.waitForTimeout(1500);
  const id = await page.locator('p.font-mono').first().innerText();
  const row = sql(`SELECT district, delivery_zone, subtotal, delivery, total FROM orders WHERE order_id='${id}'`);
  const left = bangla(await page.locator('body').innerText());
  check(left.length === 0, `thank-you page is English${left.length ? `, but has: ${left.join(' | ')}` : ''}`);
  if (shots) await shots.thanks?.(page);
  check(errs.length === 0, `no errors on the way ${errs.join(' ; ')}`);
  await page.close(); return row.split('\t');
}
const near = async (page, sel, up) => { await page.locator(sel).evaluate((e, u) => window.scrollTo({ top: e.getBoundingClientRect().top + scrollY - u, behavior: 'instant' }), up); await page.waitForTimeout(500); };
{ // picture 1: Dhaka chosen, nothing picked yet
  const page = await ctx.newPage(); await page.goto(`${B}/product/step-first-walker-moon-light`); await page.getByRole('button', { name: 'Red' }).first().click().catch(() => {});
  await page.getByRole('button', { name: 'Buy Now', exact: true }).first().click(); await page.waitForURL('**/checkout**');
  for (const [k, v] of [['phone', '01712845633'], ['firstName', 'Rahima'], ['lastName', 'Khatun'], ['address', 'House 7, College Road, Savar']]) await page.locator(`#co-${k}`).fill(v);
  await page.locator('#co-district').selectOption({ label: 'Dhaka' }); await page.evaluate(() => document.activeElement.blur()); await near(page, '#co-district', 130);
  await page.screenshot({ path: `${OUT}/owner-1-ask.png` }); await page.close();
}
const rows = [
  ['Dhaka city', '60.00', await order({ slug: 'table-ball-happy-winner', tel: '01812845634', district: 'Dhaka', area: 'inside_dhaka', address: 'House 12, Road 3, Dhanmondi' })],
  ['Savar', '100.00', await order({ slug: 'led-desk-lamp', tel: '01712845633', district: 'Dhaka', area: 'sub_dhaka', address: 'House 7, College Road, Savar', shots: {
    picked: async (page) => { await page.evaluate(() => document.activeElement.blur()); await near(page, '#co-district', 130); await page.screenshot({ path: `${OUT}/owner-2-picked.png` }); },
    thanks: async (page) => { await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(5000); await page.screenshot({ path: `${OUT}/owner-3-thanks.png` }); await page.screenshot({ path: `${OUT}/thanks-full.jpg`, type: 'jpeg', quality: 70, fullPage: true }); } } })],
  ['Gazipur', '130.00', await order({ slug: 'led-desk-lamp', tel: '01912845635', district: 'Gazipur', address: 'House 9, Tongi Bazar' })],
];
for (const [name, want, row] of rows) check(row[3] === want && Number(row[4]) === Number(row[2]) + Number(want), `${name}: ${row.join(' ')}`);

// ── every page, five widths ──
const pages = ['/', '/shop', '/shop?cat=kids-games', '/product/step-first-walker-moon-light', '/cart', '/checkout', '/track-order', '/contact', '/faq', '/about', '/shipping-policy', '/return-policy', '/refund-policy', '/privacy-policy', '/terms', '/login', '/wishlist', '/no-such-page'];
for (const w of [320, 360, 390, 412, 1280]) {
  const c = await browser.newContext(w < 700 ? phone(w) : desk); const page = await c.newPage(); const errs = []; watch(page, errs); follow(page);
  await page.goto(`${B}/product/table-ball-happy-winner`); await page.getByRole('button', { name: 'Add to Cart', exact: true }).click(); await page.getByText('Added to cart').first().waitFor();
  for (const path of pages) {
    await page.goto(B + path); await quiet(page, `${w}px ${path}`);
    for (let y = 0; y < 5000; y += 700) { await page.evaluate((t) => window.scrollTo(0, t), y); await page.waitForTimeout(40); }
    await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(250);
    const over = await cut(page); if (over.length) { bad++; console.log(`FAIL ${w}px ${path}: cut off ${over}`); }
    if ([320, 390, 1280].includes(w)) await page.screenshot({ path: `${OUT}/page-${w}-${path.replace(/[^a-z0-9]+/g, '_') || 'home'}.jpg`, type: 'jpeg', quality: 60, fullPage: false });
  }
  const real = errs.filter((e) => !e.startsWith('404 /no-such-page')); check(real.length === 0, `${w}px: ${pages.length} pages, no page errors ${[...new Set(real)].join(' ; ')}`); await c.close();
}

// ── admin ──
const { cookie } = JSON.parse(readFileSync('/tmp/login.json', 'utf8'));
for (const [id, name, tel] of [['26501', 'Kamal Hossain', '01712845641'], ['26502', 'Sadia Akter', '01812845642']])
  sql(`INSERT INTO orders (order_id, customer_name, customer_phone, district, delivery_area, delivery_zone, address, subtotal, delivery, total, payment, payment_phone, payment_txn_id, status, created_at) VALUES ('${id}','${name}','${tel}','ঢাকা','ঢাকা','inside_dhaka','House 4, Road 11, Mirpur',1080,60,1140,'bkash','${tel}','CLK7Q2M9XA','pending', NOW()); INSERT INTO order_items (order_id, product_id, product_name, quantity, price, total) SELECT id, 102, 'Table Ball – Happy Winner', 1, 1080, 1080 FROM orders WHERE order_id='${id}'`);
for (const w of [390, 1280]) {
  const c = await browser.newContext(w < 700 ? phone(w, 844) : { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  await c.addCookies(cookie.split('; ').map((kv) => ({ name: kv.split('=')[0], value: kv.split('=')[1], url: B })));
  await c.addInitScript(() => localStorage.setItem('imegamart_admin', JSON.stringify({ id: 1, email: 'owner@example.test', name: 'Owner', role: 'admin', expiresAt: Date.now() + 36e5 })));
  const page = await c.newPage(); const errs = []; watch(page, errs);
  await page.goto(`${B}/ci-admin/orders`); await page.getByText('26502').first().waitFor(); await page.waitForTimeout(800);
  check((await cut(page)).length === 0, `${w}px admin Orders: nothing cut off ${await cut(page)}`); await page.screenshot({ path: `${OUT}/admin-orders-${w}.png` });
  for (const [path, tab] of [['courier', 'Delivery Charges'], ['content', 'Delivery']]) {
    await page.goto(`${B}/ci-admin/${path}`); await page.getByText(tab, { exact: true }).last().click(); await page.locator('#delivery-suburbDhaka').waitFor(); await page.waitForTimeout(500);
    const v = await page.locator('input[id^="delivery-"]').evaluateAll((els) => els.map((i) => `${i.id.slice(9)}=${i.value}`).join(' '));
    check(v.includes('insideDhaka=60') && v.includes('outsideDhaka=130') && v.includes('suburbDhaka=100') && v.includes('freeDeliveryMinAmount=3000') && (await cut(page)).length === 0, `${w}px admin ${path}: ${v}`);
    await page.screenshot({ path: `${OUT}/admin-${path}-${w}.png` });
    if (w === 1280 && path === 'courier') {
      await page.locator('#delivery-suburbDhaka').fill('110'); await page.getByRole('button', { name: /Save/ }).last().click(); await page.waitForTimeout(1200);
      check(JSON.parse(sql("SELECT setting_value FROM site_settings WHERE setting_key='delivery_charges'")).suburbDhaka === 110, 'a new sub-area rate is saved and the others stay: ' + sql("SELECT setting_value FROM site_settings WHERE setting_key='delivery_charges'"));
      sql(`UPDATE site_settings SET setting_value='{"insideDhaka":60,"outsideDhaka":130,"suburbDhaka":100,"freeDeliveryMinAmount":3000}' WHERE setting_key='delivery_charges'`);
    }
  }
  await page.goto(`${B}/ci-admin/settings`); await page.getByText('Branding', { exact: true }).first().click().catch(() => {}); await page.waitForTimeout(700);
  check(await page.getByText('Live Purchase Notification').count() === 0, `${w}px admin Settings: the dead switch is gone`); if (w === 1280) await page.screenshot({ path: `${OUT}/admin-settings-1280.png`, fullPage: true });
  check(errs.length === 0, `${w}px admin: no errors ${[...new Set(errs)].join(' ; ')}`); await c.close();
}
await browser.close(); console.log(`failures: ${bad}`);
