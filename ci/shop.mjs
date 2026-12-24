import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { watched } from './guard.mjs';
const OUT = process.argv[2]; const B = 'http://127.0.0.1';
const sql = (q) => execFileSync('docker', ['exec', 'db', 'mariadb', '-uroot', '--default-character-set=utf8mb4', 'imegamart_local', '-N', '-e', q]).toString().trim();
let bad = 0; const check = (ok, what) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const browser = await chromium.launch({ channel: 'chrome' });
const phone = (w, h = 780) => ({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const desk = { viewport: { width: 1280, height: 900 } };
const watch = (page, errs) => { page.on('pageerror', (e) => errs.push(String(e).slice(0, 160))); page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(B)) errs.push(`${r.status()} ${r.url().slice(B.length)}`); }); };
const open = new Map(); const follow = (page) => { const s = new Set(); open.set(page, s); page.on('request', (r) => { if (!r.url().endsWith('/api/admin-entry.php')) s.add(r.url()); }); for (const e of ['requestfinished', 'requestfailed']) page.on(e, (r) => s.delete(r.url())); };
const quiet = async (page, where) => { await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => { const left = [...open.get(page)]; if (left.length) { bad++; console.log(`FAIL ${where}: still loading ${left.slice(0, 5).join(' , ')}`); } }); };
const cut = (page) => page.evaluate(() => {
  const vw = document.documentElement.clientWidth;
  return [...document.querySelectorAll('body *')].filter((el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.right <= vw + 1) return false;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (['auto', 'scroll', 'hidden', 'clip'].includes(getComputedStyle(p).overflowX) && !p.className.includes?.('overflow-x-clip')) return false;
    return true;
  }).slice(0, 3).map((el) => `${el.tagName}.${String(el.className).slice(0, 60)}`);
});
// Text that is shortened with dots, or that reaches the edge of its own button.
const tight = (page) => page.evaluate(() => {
  const out = new Set();
  for (const el of document.querySelectorAll('body *')) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || el.closest('.sr-only, script, style')) continue;
    const st = getComputedStyle(el), r = el.getBoundingClientRect(); if (st.visibility === 'hidden' || r.width < 3 || r.height < 3) continue;
    const say = el.textContent.trim().replace(/\s+/g, ' ').slice(0, 45);
    if (st.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1 && !['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) out.add(`shortened: ${say}`);
    const box = el.closest('button, a'); if (!box) continue; const b = getComputedStyle(box); if (b.backgroundColor === 'rgba(0, 0, 0, 0)' && b.borderTopWidth === '0px') continue;
    const range = document.createRange(); range.selectNodeContents(el); const x = range.getBoundingClientRect(), y = box.getBoundingClientRect();
    if (x.width && (x.left < y.left + 3 || x.right > y.right - 3 || x.top < y.top || x.bottom > y.bottom + 1)) out.add(`at the edge: ${say}`);
  }
  return [...out];
});
// The words in the first HTML against the page once the app runs.
const words = async (page, path) => {
  const html = await (await page.request.get(B + path)).text(); const plain = (v) => page.evaluate((x) => { const e = document.createElement('textarea'); e.innerHTML = x; return e.value; }, v ?? '');
  const served = [await plain(html.match(/<title>([^<]*)/)?.[1]), await plain(html.match(/name="description"[^>]*content="([^"]*)/)?.[1]), new URL(await plain(html.match(/rel="canonical"[^>]*href="([^"]*)/)?.[1])).href.replace(/^https?:\/\/[^/]+/, '')];
  const shown = await page.evaluate(() => [document.title, document.querySelector('meta[name="description"]')?.content, new URL(document.querySelector('link[rel="canonical"]')?.href).href.replace(/^https?:\/\/[^/]+/, '')]);
  check(JSON.stringify(served) === JSON.stringify(shown), `${path}: same title, description and address before and after the app runs${JSON.stringify(served) === JSON.stringify(shown) ? '' : ` ${JSON.stringify(served)} / ${JSON.stringify(shown)}`}`);
  // Every text of the first HTML stands in the finished page too: what a search engine is served is what a customer sees.
  const lost = await page.evaluate((h) => { const key = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}৳]+/gu, ''); const whole = key(document.body.textContent); const first = new DOMParser().parseFromString(h, 'text/html').getElementById('root'); first.querySelectorAll('script, style').forEach((e) => e.remove());
    const out = []; const walk = document.createTreeWalker(first, NodeFilter.SHOW_TEXT); let n = 0; for (let t; (t = walk.nextNode());) { const k = key(t.data); if (!k) continue; n++; if (!whole.includes(k)) out.push(t.data.trim().slice(0, 60)); } return { n, out, h1: first.querySelector('h1')?.textContent, app: document.querySelector('h1')?.textContent }; }, html);
  check(lost.out.length === 0 && (lost.h1 ?? '').trim() === (lost.app ?? '').trim(), `${path}: all ${lost.n} texts of the first HTML are on the page, under the same heading "${lost.app}"${lost.out.length ? ` MISSING: ${lost.out.join(' | ')}` : ''}${lost.h1 === lost.app ? '' : ` (first "${lost.h1}")`}`);
};
const bangla = (text) => text.split('\n').filter((l) => /[\u0985-\u09b9\u09be-\u09cc]/.test(l));
const button = (page) => page.getByRole('button', { name: 'Complete order', exact: true });
const writeCity = async (page, city) => { await page.getByLabel('City', { exact: true }).fill(city); await page.getByLabel('City', { exact: true }).blur(); await page.waitForTimeout(400); };
const rates = async (page) => { const s = page.locator('section[aria-labelledby="co-shipping-title"]'); const all = (await s.innerText()).replace(/\n+/g, ' / '); const on = await s.locator('label').evaluateAll((ls) => ls.filter((l) => l.querySelector('input').checked).map((l) => l.innerText.replace(/\s*\n\s*/g, ' ')).join(' + ')); return { all, on, off: await s.locator('input:disabled').count() }; };

// ── three orders ──
sql("INSERT INTO site_settings (setting_key, setting_value) VALUES ('order_number_next', '26511') ON DUPLICATE KEY UPDATE setting_value = '26511'");
sql(`ALTER TABLE products ADD COLUMN IF NOT EXISTS inline_checkout TINYINT(1) DEFAULT 0; UPDATE products SET inline_checkout = 1, variants = '${JSON.stringify(['Red', 'Blue'].map((color, i) => ({ id: `c${i}`, size: '', color, colorHex: ['#d22', '#22d'][i], stock: 4 + i, price: 2550, sku: '', image: '', images: [] })))}' WHERE id = 101`); // as on the live shop: the order form inside the Moon Light page
const ctx = await browser.newContext(phone(360, 760));
async function order({ slug, tel, city, address, want, pick, repick, email, shots }) {
  sql('DELETE FROM order_guard_attempts'); await new Promise((r) => setTimeout(r, 6500)); // orders.php takes ten a minute from one address
  const page = await ctx.newPage(); const errs = []; watch(page, errs);
  await page.goto(`${B}/product/${slug}`); await page.getByRole('button', { name: 'Buy Now', exact: true }).first().click();
  await page.waitForURL('**/checkout**'); await page.waitForTimeout(500);
  const before = Number(sql('SELECT COUNT(*) FROM orders'));
  check(await page.getByLabel('Phone number', { exact: true }).count() === 1 && await page.getByLabel('Email (optional)', { exact: true }).count() === 1, 'phone and email are two fields');
  if (shots) await shots.empty?.(page);
  await button(page).click(); await page.waitForTimeout(700);
  check(await page.getByText('Please enter your city', { exact: true }).isVisible() && Number(sql('SELECT COUNT(*) FROM orders')) === before, 'an empty form is stopped and says what is missing');
  if (shots) await shots.errors?.(page);
  await page.getByLabel('Phone number', { exact: true }).fill(tel); if (email) await page.getByLabel('Email (optional)', { exact: true }).fill(email);
  await page.getByLabel('First name (optional)', { exact: true }).fill('Rahima'); await page.getByLabel('Last name', { exact: true }).fill('Khatun'); await page.getByLabel('Full address with thana', { exact: true }).fill(address);
  await writeCity(page, city); let row = await rates(page);
  if (pick) {
    check(row.on === '' && row.off === 0, `${city}: not known, so nothing is chosen for the customer (${row.all})`);
    await button(page).click(); await page.waitForTimeout(600); check(Number(sql('SELECT COUNT(*) FROM orders')) === before, 'and without a rate the order is stopped');
    await page.getByRole('radio', { name: pick }).check(); await page.waitForTimeout(300); row = await rates(page);
  }
  if (repick) { await page.getByRole('radio', { name: repick }).check(); await page.waitForTimeout(300); row = await rates(page); }
  check(row.off === 0 && ['Inside Dhaka', 'Dhaka sub-area', 'Outside Dhaka'].every((x) => row.all.includes(x)), 'three options, all open');
  console.log(`-- ${city}: ${row.all}  [chosen: ${row.on}]`); check(row.on.includes(want), `${city}: the chosen rate is ${want}`);
  if (shots) await shots.picked?.(page);
  await button(page).click(); await page.waitForURL('**/order-confirmed**'); await page.waitForTimeout(1500);
  const id = await page.locator('p.font-mono').first().innerText();
  const saved = sql(`SELECT district, delivery_zone, subtotal, delivery, total, delivery_area, address, COALESCE(customer_email, '-') FROM orders WHERE order_id='${id}'`);
  const left = bangla(await page.locator('body').innerText()).filter((l) => !l.includes(address) && !l.includes(city)); // what the customer wrote stays as written
  check(left.length === 0, `thank-you page is English${left.length ? `, but has: ${left.join(' | ')}` : ''}`);
  if (shots) await shots.thanks?.(page);
  check(errs.length === 0, `no errors on the way ${errs.join(' ; ')}`);
  await page.close(); return [id, ...saved.split('\t')];
}
const shot = (name, sel = 'main') => async (page) => { await page.mouse.move(2, 2); await page.evaluate(() => document.activeElement.blur()); await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' })); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/owner-${name}.png`, fullPage: true }); };
const rows = [
  ['Dhanmondi', 'inside_dhaka', '80.00', 'dhanmondi-dhaka', 'ঢাকা', 'House 12, Road 3, Dhanmondi', 'rahima@example.com', await order({ slug: 'table-ball-happy-winner', tel: '01812845634', city: 'Dhanmondi', want: '৳80', address: 'House 12, Road 3', email: 'rahima@example.com', shots: { empty: shot('1-empty'), errors: shot('2-errors'), picked: shot('3-dhaka') } })],
  ['Dhaka', 'inside_dhaka', '80.00', '', 'ঢাকা', 'House 12, Road 3, Banani', '-', await order({ slug: 'led-desk-lamp', tel: '01812845637', city: 'Dhaka', want: '৳80', address: 'House 12, Road 3, Banani' })],
  ['Savar', 'sub_dhaka', '100.00', 'savar-dhaka', 'ঢাকা', 'House 7, College Road, Savar', '-', await order({ slug: 'led-desk-lamp', tel: '01712845633', city: 'Savar', want: '৳100', address: 'House 7, College Road', shots: { picked: shot('4-savar'),
    thanks: async (page) => { await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(5000); await page.screenshot({ path: `${OUT}/owner-5-thanks.png` }); await page.screenshot({ path: `${OUT}/thanks-full.jpg`, type: 'jpeg', quality: 70, fullPage: true }); } } })],
  ['Ashulia, written in Bangla', 'sub_dhaka', '100.00', 'ashulia-dhaka', 'ঢাকা', 'বাসা ৫, জামগড়া, আশুলিয়া', '-', await order({ slug: 'led-desk-lamp', tel: '01612845636', city: 'আশুলিয়া', want: '৳100', address: 'বাসা ৫, জামগড়া, আশুলিয়া' })],
  ['Gazipur', 'outside_dhaka', '130.00', '', 'গাজীপুর', 'House 9, Tongi Bazar', '-', await order({ slug: 'led-desk-lamp', tel: '01912845635', city: 'Gazipur', want: '৳130', address: 'House 9, Tongi Bazar' })],
  ['Sreepur, Gazipur: the thana goes along', 'outside_dhaka', '130.00', 'sreepur-gazipur', 'গাজীপুর', 'House 9, Sreepur', '-', await order({ slug: 'led-desk-lamp', tel: '01912845638', city: 'Sreepur, Gazipur', want: '৳130', address: 'House 9' })],
  ['Dhaka as the city, Bogura in the address', 'inside_dhaka', '80.00', '', 'ঢাকা', 'Malotinagar bogura', '-', await order({ slug: 'led-desk-lamp', tel: '01912845642', city: 'Dhaka', want: 'Inside Dhaka ৳80', address: 'Malotinagar bogura' })],
  ['Dhaka as the city, the customer picks the sub-area', 'sub_dhaka', '100.00', '', 'ঢাকা', 'House 7, Savar', '-', await order({ slug: 'led-desk-lamp', tel: '01912845643', city: 'Dhaka', want: 'Dhaka sub-area ৳100', repick: /Dhaka sub-area/, address: 'House 7, Savar' })],
  ['Rajshahi, the customer picks Inside Dhaka', 'inside_dhaka', '80.00', 'Rajshahi', 'ঢাকা', 'House 9, Rajshahi', '-', await order({ slug: 'led-desk-lamp', tel: '01912845644', city: 'Rajshahi', want: 'Inside Dhaka ৳80', repick: /Inside Dhaka/, address: 'House 9' })],
  ['a city nobody knows, outside', 'outside_dhaka', '130.00', '', 'Kalibari', 'House 2', '-', await order({ slug: 'led-desk-lamp', tel: '01912845639', city: 'Kalibari', want: '৳130', pick: /Outside Dhaka/, address: 'House 2' })],
  ['a city nobody knows, inside', 'inside_dhaka', '80.00', 'Kalibari', 'ঢাকা', 'House 2, Kalibari', '-', await order({ slug: 'led-desk-lamp', tel: '01912845640', city: 'Kalibari', want: '৳80', pick: /Inside Dhaka/, address: 'House 2' })],
];
for (const [name, zone, want, area, district, address, mail, row] of rows) check(row[1] === district && row[2] === zone && row[4] === want && Number(row[5]) === Number(row[3]) + Number(want) && row[6] === (area || 'NULL') && row[7] === address && row[8] === mail, `${name}: ${row.join(' | ')}`);

{ // ── from inside a product page ──
  sql('DELETE FROM order_guard_attempts'); const before = Number(sql('SELECT COUNT(*) FROM orders'));
  const page = await ctx.newPage(); const errs = []; watch(page, errs); await page.goto(`${B}/product/step-first-walker-moon-light`);
  await page.locator('#pdp-checkout form').waitFor({ state: 'attached' }); await page.getByLabel('Phone number', { exact: true }).fill('01512845641');
  await page.getByLabel('Last name', { exact: true }).fill('Khatun'); await page.getByLabel('Full address with thana', { exact: true }).fill('House 1'); await writeCity(page, 'Mirpur 10, Dhaka');
  await button(page).click(); await page.waitForTimeout(700);
  check(await page.getByText('Please choose Colour first').isVisible() && Number(sql('SELECT COUNT(*) FROM orders')) === before, 'inside a product page: without a colour there is no order, and the page says so');
  await page.getByRole('button', { name: 'Blue', exact: true }).click(); await page.waitForTimeout(300);
  await page.locator('#pdp-checkout').screenshot({ path: `${OUT}/owner-6-inside.png` });
  await button(page).click(); await page.waitForURL('**/order-confirmed**'); await page.waitForTimeout(800); const id = await page.locator('p.font-mono').first().innerText();
  const row = sql(`SELECT o.delivery_zone, o.delivery, o.total, o.delivery_area, o.address, i.variant FROM orders o JOIN order_items i ON i.order_id = o.id WHERE o.order_id='${id}'`).split('\t');
  check(row[0] === 'inside_dhaka' && row[1] === '80.00' && row[2] === '2630.00' && row[5] === 'Blue', `inside a product page: ${id} | ${row.join(' | ')}`); check(errs.length === 0, `no errors on the way ${errs.join(' ; ')}`); await page.close();
}

// ── every page, five widths ──
const pages = ['/', '/shop', '/offers', '/collections/kids-games', '/product/step-first-walker-moon-light', '/cart', '/checkout', '/track-order', '/contact', '/faq', '/about', '/shipping-policy', '/return-policy', '/refund-policy', '/privacy-policy', '/terms', '/login', '/wishlist', '/no-such-page'];
for (const w of [320, 360, 390, 412, 1280]) {
  const c = await browser.newContext(w < 700 ? phone(w) : desk); const page = await watched(await c.newPage()); const errs = []; watch(page, errs); follow(page); const told = new Set();
  await page.goto(`${B}/product/table-ball-happy-winner`); await page.getByRole('button', { name: 'Add to Cart', exact: true }).click(); await page.getByText('Added to cart').first().waitFor();
  for (const path of pages) {
    await page.goto(B + path); await quiet(page, `${w}px ${path}`);
    for (let y = 0; y < 5000; y += 700) { await page.evaluate((t) => window.scrollTo(0, t), y); await page.waitForTimeout(40); }
    await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(250);
    const small = (await tight(page)).filter((x) => !told.has(x)); small.forEach((x) => told.add(x)); if (small.length) console.log(`note ${w}px ${path}: ${small.join(' | ')}`);
    if (w === 390 && !['/cart', '/checkout', '/login', '/wishlist', '/no-such-page'].includes(path)) await words(page, path);
    const over = await cut(page); if (over.length) { bad++; console.log(`FAIL ${w}px ${path}: cut off ${over}`); }
    if ([320, 390, 1280].includes(w)) await page.screenshot({ path: `${OUT}/page-${w}-${path.replace(/[^a-z0-9]+/g, '_') || 'home'}.jpg`, type: 'jpeg', quality: 60, fullPage: false });
  }
  const real = errs.filter((e) => !e.startsWith('404 /no-such-page') && e !== '404 /api/admin-entry.php'); check(real.length === 0, `${w}px: ${pages.length} pages, no page errors ${[...new Set(real)].join(' ; ')}`); await c.close();
}

// ── admin ──
const { cookie } = JSON.parse(readFileSync('/tmp/login.json', 'utf8'));
for (const [id, name, tel] of [['26501', 'Kamal Hossain', '01712845641'], ['26502', 'Sadia Akter', '01812845642']])
  sql(`INSERT INTO orders (order_id, customer_name, customer_phone, district, delivery_area, delivery_zone, address, subtotal, delivery, total, payment, payment_phone, payment_txn_id, status, created_at) VALUES ('${id}','${name}','${tel}','ঢাকা','ঢাকা','inside_dhaka','House 4, Road 11, Mirpur',1080,60,1140,'bkash','${tel}','CLK7Q2M9XA','pending', NOW()); INSERT INTO order_items (order_id, product_id, product_name, quantity, price, total) SELECT id, 102, 'Table Ball – Happy Winner', 1, 1080, 1080 FROM orders WHERE order_id='${id}'`);
for (const w of [390, 1280]) {
  const c = await browser.newContext(w < 700 ? phone(w, 844) : { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  await c.addCookies(cookie.split('; ').map((kv) => ({ name: kv.split('=')[0], value: kv.split('=')[1], url: B })));
  await c.addInitScript(() => localStorage.setItem('imegamart_admin', JSON.stringify({ id: 1, email: 'owner@example.test', name: 'Owner', role: 'admin', expiresAt: Date.now() + 36e5 })));
  const page = await watched(await c.newPage()); const errs = []; watch(page, errs);
  await page.goto(`${B}/ci-admin/orders`); await page.getByText('26502').first().waitFor(); await page.waitForTimeout(800);
  check((await cut(page)).length === 0, `${w}px admin Orders: nothing cut off ${await cut(page)}`); await page.screenshot({ path: `${OUT}/admin-orders-${w}.png` });
  { const card = page.locator('article').filter({ hasText: '26502' }).first(); await card.scrollIntoViewIfNeeded(); await page.waitForTimeout(300); check(await card.getByText('Same TxnID as order 26501').isVisible(), `${w}px admin: the card names the other order with the same TxnID`); await card.screenshot({ path: `${OUT}/admin-card-${w}.png` });
    await card.getByRole('button', { name: 'Details' }).click(); await page.getByText('Same TxnID as order 26501').last().waitFor(); await page.waitForTimeout(900); await page.screenshot({ path: `${OUT}/admin-detail-${w}.png` }); }
  for (const [path, tab] of [['courier', 'Delivery Charges'], ['content', 'Delivery']]) {
    await page.goto(`${B}/ci-admin/${path}`); await page.getByText(tab, { exact: true }).last().click(); await page.locator('#delivery-suburbDhaka').waitFor(); await page.waitForTimeout(500);
    const v = await page.locator('input[id^="delivery-"]').evaluateAll((els) => els.map((i) => `${i.id.slice(9)}=${i.value}`).join(' '));
    check(v.includes('insideDhaka=80') && v.includes('outsideDhaka=130') && v.includes('suburbDhaka=100') && v.includes('freeDeliveryMinAmount=3000') && (await cut(page)).length === 0, `${w}px admin ${path}: ${v}`);
    await page.screenshot({ path: `${OUT}/admin-${path}-${w}.png` });
    if (w === 1280 && path === 'courier') {
      await page.locator('#delivery-suburbDhaka').fill('110'); await page.getByRole('button', { name: /Save/ }).last().click(); await page.waitForTimeout(1200);
      check(JSON.parse(sql("SELECT setting_value FROM site_settings WHERE setting_key='delivery_charges'")).suburbDhaka === 110, 'a new sub-area rate is saved and the others stay: ' + sql("SELECT setting_value FROM site_settings WHERE setting_key='delivery_charges'"));
      { // the shop quotes and charges the new rate at once
        const s2 = await (await browser.newContext(phone(390))).newPage(); await s2.goto(`${B}/product/led-desk-lamp`); await s2.getByRole('button', { name: 'Buy Now', exact: true }).first().click(); await s2.waitForURL('**/checkout**');
        await writeCity(s2, 'Savar'); const now = await rates(s2); check(now.on.includes('110'), `after saving, the checkout says: ${now.on}`); await s2.context().close();
      }
      // back the way the owner would do it: by the form, which also makes the server forget the old rates
      await page.locator('#delivery-suburbDhaka').fill('100'); await page.getByRole('button', { name: /Save/ }).last().click(); await page.waitForTimeout(1200);
      check(JSON.parse(sql("SELECT setting_value FROM site_settings WHERE setting_key='delivery_charges'")).suburbDhaka === 100, 'and set back to 100 the same way');
    }
  }
  { // the shop's own browser: the mark an admin's session leaves, and the switch that counts it for a day
    // Made-up ids: on this address the page loads no tag library, and without a token the relays send nothing on.
    sql(`INSERT INTO site_settings (setting_key, setting_value) VALUES ('tracking_config', '{"fbPixelId":"000000000000000","fbPixelEnabled":true,"tiktokPixelId":"CMOCKTIKTOK0000","tiktokPixelEnabled":true}') ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`);
    const box = page.getByLabel('Leave this browser out of tracking'); const openTab = async () => { await page.goto(`${B}/ci-admin/settings`); await page.getByText('Tracking', { exact: true }).last().click(); await box.waitFor({ state: 'attached' }); await page.waitForTimeout(700); }; await openTab();
    const mark = async () => (await c.cookies()).find((x) => x.name === '_imm_staff'); const first = await mark();
    check(first?.value === '1' && (first.expires - Date.now() / 1000) / 86400 > 364 && await box.isChecked(), `${w}px admin Tracking: this browser is left out for a year (${first?.value}, ${Math.round((first?.expires - Date.now() / 1000) / 86400)} days)`);
    check((await cut(page)).length === 0, `${w}px admin Tracking: nothing cut off ${await cut(page)}`); await page.screenshot({ path: `${OUT}/admin-tracking-${w}.png` });
    const card = page.locator('div.border').filter({ has: page.getByText('Leave this browser out of tracking') }).last(); await card.screenshot({ path: `${OUT}/own-browser-${w}-out.png` });
    const s3 = await c.newPage(); const relayed = []; s3.on('request', (r) => { if (/\/api\/track\/(facebook|tiktok)/.test(r.url())) relayed.push(r.url()); });
    await s3.goto(`${B}/product/led-desk-lamp`); await s3.waitForTimeout(6000); check(relayed.length === 0, `${w}px: the shop opened in that browser sends nothing to the relays (${relayed.length})`);
    await box.click(); await page.waitForTimeout(300); const later = Number((await mark())?.value) - Date.now() / 1000;
    check(!(await box.isChecked()) && later > 86000 && later <= 86400, `${w}px: switched off, it is counted for ${Math.round(later / 3600)} hours`); await card.screenshot({ path: `${OUT}/own-browser-${w}-counted.png` });
    await s3.reload(); await s3.waitForTimeout(6000); check(relayed.length >= 2, `${w}px: then the shop sends again (${relayed.length})`); await s3.close();
    await openTab(); check(!(await box.isChecked()) && Number((await mark())?.value) > 1e9, `${w}px: a session check does not end the test early`);
    await box.click(); await page.waitForTimeout(300); check((await mark())?.value === '1', `${w}px: switched on again, it is left out at once`);
  }
  await page.goto(`${B}/ci-admin/settings`); await page.getByText('Branding', { exact: true }).first().click().catch(() => {}); await page.waitForTimeout(700);
  check(await page.getByText('Live Purchase Notification').count() === 0, `${w}px admin Settings: the dead switch is gone`); if (w === 1280) await page.screenshot({ path: `${OUT}/admin-settings-1280.png`, fullPage: true });
  { const real = errs.filter((e) => !e.startsWith('404 /ci-admin')); check(real.length === 0, `${w}px admin: no errors ${[...new Set(real)].join(' ; ')}`); } // the page itself answers 404: boot.php does not give the secret path away await c.close();
}
await browser.close(); console.log(`failures: ${bad}`);
