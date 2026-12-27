// One whole visit, from the first page to a placed order, with every tracking request written down and none sent.
// The tag libraries come through Node; Chrome itself can reach only this test shop, so nothing gets to Google, Meta or TikTok.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { chromium } from '@playwright/test';
const OUT = process.argv[2]; const ONLY = (process.argv[3] || '').split(',').filter(Boolean); const B = 'http://immbd.example';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const UA_PHONE = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const sha = (v) => (v ? createHash('sha256').update(v).digest('hex') : ''); const tail = (o) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}~${String(v).slice(-5)}`).join(' ');
const sql = (q) => execFileSync('docker', ['exec', 'db', 'mariadb', '-uroot', '--default-character-set=utf8mb4', 'imegamart_local', '-N', '-e', q]).toString().trim();
// The public half of the live setting; no access token, so the shop's own relay sends nothing on either.
const cfg = { fbPixelId: '1686401559576057', fbPixelEnabled: true, gtmId: 'GTM-T6WG27D3', gtmEnabled: true, ga4Id: 'G-8FT8N01G1W', ga4Enabled: true, tiktokPixelId: 'DB9IQ8RC77UB3AQV2VHG', tiktokPixelEnabled: true };
sql(`INSERT INTO site_settings (setting_key, setting_value) VALUES ('tracking_config', '${JSON.stringify(cfg)}') ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`);

const OWN = (u) => u.hostname === 'immbd.example' || u.hostname.endsWith('.immbd.example');
const cache = new Map();
const lib = (href) => {
  const u = new URL(href); if (u.searchParams.has('domain')) u.searchParams.set('domain', 'immbd.com');
  if (!cache.has(u.href)) cache.set(u.href, fetch(u, { headers: { 'user-agent': UA, referer: 'https://immbd.com/' } }).then(async (r) => ({ status: r.status, type: r.headers.get('content-type') || 'text/javascript', body: Buffer.from(await r.arrayBuffer()) })));
  return cache.get(u.href);
};
const isLib = (u, m) => m === 'GET' && ((u.hostname === 'www.googletagmanager.com' && /^\/(gtm\.js|gtag\/(js|destination))$/.test(u.pathname))
  || (u.hostname === 'connect.facebook.net' && /\.js$|^\/signals\//.test(u.pathname)) || (u.hostname === 'analytics.tiktok.com' && /^\/i18n\/pixel\/.*\.js$/.test(u.pathname)));

// The container as published: its tags, triggers and variables.
{
  const js = (await lib('https://www.googletagmanager.com/gtm.js?id=GTM-T6WG27D3')).body.toString(); const i = js.indexOf('{', js.indexOf('"resource"'));
  let depth = 0, str = false, j = i; for (; j < js.length; j++) { const ch = js[j]; if (str) { if (ch === '\\') j++; else if (ch === '"') str = false; } else if (ch === '"') str = true; else if (ch === '{') depth++; else if (ch === '}' && !--depth) break; }
  try { writeFileSync(`${OUT}/gtm.json`, JSON.stringify(JSON.parse(js.slice(i, j + 1)), null, 1)); } catch (e) { writeFileSync(`${OUT}/gtm.json`, js.slice(i, j + 1)); console.log('container kept as text:', e.message); }
}

const browser = await chromium.launch({ channel: 'chrome', args: ['--host-resolver-rules=MAP immbd.example 127.0.0.1, MAP *.immbd.example 127.0.0.1, MAP * ~NOTFOUND', '--unsafely-treat-insecure-origin-as-secure=http://immbd.example,http://office.immbd.example'] });
const parse = (t) => { try { return JSON.parse(t); } catch { return null; } };
const short = (v, n = 60) => (v == null ? '' : String(typeof v === 'string' ? v : JSON.stringify(v)).slice(0, n));

// Cloudflare's tag gateway puts Google's container into every page of the live shop, in front of our own code.
const GATEWAY = `<script>(function(w,d,s,l){w[l]=w[l]||[];(function(){w[l].push(arguments);})('set','developer_id.dY2E1Nz',true);var f=d.getElementsByTagName(s)[0],j=d.createElement(s);j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id=GTM-T6WG27D3';f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer');</script>`;
let visits = 0; // the shop stops a fourth order from one phone
async function visit(label, { phone = false, init, patch, gateway = false, staff = false, steps } = {}) {
  if (ONLY.length && !ONLY.includes(label)) return;
  const hits = [], other = new Map(), said = new Set(); let at = 'landing'; const t0 = Date.now();
  const add = (via, name, id, more = {}) => hits.push({ at, t: Date.now() - t0, via, name: name || '?', id: id || '', ...more });
  const note = (q, u) => {
    const post = q.postDataBuffer()?.toString('utf8') || '';
    if (/(^|\.)facebook\.com$/.test(u.hostname) && u.pathname.startsWith('/tr')) {
      const p = new URLSearchParams(u.search);
      if (post.includes('form-data; name=')) for (const m of post.matchAll(/name="([^"]+)"\r?\n\r?\n([\s\S]*?)\r?\n--/g)) p.set(m[1], m[2]); else for (const [k, v] of new URLSearchParams(post)) p.set(k, v);
      return add('Meta browser', p.get('ev'), p.get('eid'), { ids: short(p.get('cd[content_ids]')), value: p.get('cd[value]') || '', user: [...p.keys()].filter((k) => /^ud/.test(k)).join(' ') + (p.get('fbp') ? ' fbp' : '') + (p.get('fbc') ? ' fbc' : '') + ` ${tail({ xid: p.get('ud[external_id]'), ph: p.get('ud[ph]'), em: p.get('ud[em]') })}`, url: short((p.get('dl') || '').replace(B, '')) });
    }
    if (u.hostname === 'analytics.tiktok.com') {
      const j = parse(post); if (!j) { const k = `${u.hostname}${u.pathname} (unread body ${post.length})`; other.set(k, (other.get(k) || 0) + 1); return undefined; }
      for (const e of j.batch || [j]) add('TikTok browser', e.event || e.action || e.type || u.pathname, e.event_id, { path: u.pathname.replace('/api/v2/', ''), ids: short((e.properties?.contents || [e.properties || {}]).map((c) => c.content_id).filter(Boolean)), value: e.properties?.value ?? '', user: Object.keys(e.context?.user || {}).filter((k) => e.context.user[k]).join(' '), url: short((e.context?.page?.url || '').replace(B, '')), trigger: e._inspection?.trigger || e.signal_insight_config?.trigger || e.auto_collected_properties?.page_trigger || '' });
      return undefined;
    }
    if (/\/(g|j)\/collect/.test(u.pathname)) {
      for (const line of post ? post.split('\n') : ['']) { const all = new URLSearchParams(u.search), own = new URLSearchParams(line); const p = { get: (k) => own.get(k) ?? all.get(k), keys: () => [...new Set([...all.keys(), ...own.keys()])] }; if (p.get('en')) add('Google', p.get('en'), p.get('ep.event_id'), { key: p.get('_c') ? 'key event' : '', user: ['em', 'epn.x', 'uid'].filter((k) => p.get(k)).join(' '), value: p.get('epn.value') || '', ids: short([...p.keys()].filter((k) => /^pr\d+$/.test(k)).map((k) => p.get(k).split('~').find((x) => x.startsWith('id'))?.slice(2))), url: short((p.get('dl') || '').replace(B, '')), title: short(p.get('dt'), 40) }); }
      return undefined;
    }
    const own = OWN(u) && u.pathname.match(/\/api\/track\/(facebook|tiktok)\.php$/)?.[1];
    if (own) { const j = parse(post) || {}; return add(own === 'facebook' ? 'Meta server' : 'TikTok server', j.event_name, j.event_id, { ids: short(j.custom_data?.content_ids), value: j.custom_data?.value ?? '', user: Object.keys(j.user_data || {}).filter((k) => j.user_data[k] && k !== 'client_user_agent').join(' ') + ` ${tail({ xid: sha(j.user_data?.external_id), ph: j.user_data?.ph, em: j.user_data?.em })}`, url: short((j.page_url || '').replace(B, '')) }); }
    if (!OWN(u)) { const k = `${u.hostname}${u.pathname}`; other.set(k, (other.get(k) || 0) + 1); }
    return undefined;
  };
  const c = await browser.newContext({ userAgent: phone ? UA_PHONE : UA, viewport: phone ? { width: 390, height: 780 } : { width: 1366, height: 768 }, isMobile: phone, hasTouch: phone });
  await c.route('**/*', async (r) => {
    const q = r.request(), u = new URL(q.url());
    if (gateway && u.hostname === 'immbd.example' && q.resourceType() === 'document') { const f = await r.fetch({ url: `http://127.0.0.1${u.pathname}${u.search}` }); return r.fulfill({ response: f, body: (await f.text()).replace(/<head[^>]*>/, (m) => m + GATEWAY) }); }
    if (OWN(u)) { note(q, u); return r.continue(); }
    if (isLib(u, q.method())) { const f = await lib(u.href); return r.fulfill({ status: f.status, contentType: f.type, headers: { 'access-control-allow-origin': '*' }, body: patch ? patch(u, f.body) : f.body }); }
    note(q, u);
    // Answered as the platforms do (a refused request makes some libraries try a second address), still without sending anything.
    if (/facebook\.com$/.test(u.hostname)) return r.fulfill({ status: 200, contentType: 'image/gif', headers: { 'access-control-allow-origin': '*' }, body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64') });
    if (u.hostname === 'analytics.tiktok.com') return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"code":0}' });
    if (/google/.test(u.hostname)) return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' }, body: '' });
    return r.abort();
  });
  // A beacon's body is hidden from the recorder; the same body in an ordinary request is not.
  await c.addInitScript(() => {
    window.__out = []; const t0 = performance.now(); const say = (how, url, body) => { try { const u = String(url?.url || url); if (!/facebook\.com/.test(u)) return; const p = new URLSearchParams(u.split('?')[1] || ''); const b = body instanceof FormData || body instanceof URLSearchParams ? body : typeof body === 'string' ? new URLSearchParams(body) : null; const g = (k) => p.get(k) || b?.get(k) || ''; window.__out.push(`${Math.round(performance.now() - t0)}ms ${how} ${g('ev') || '?'} id=${g('eid').slice(-8) || 'none'} length ${u.length} ${u.split('?')[0]}`); } catch (e) { window.__out.push(`${how}: ${e.message}`); } };
    const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src'); Object.defineProperty(HTMLImageElement.prototype, 'src', { ...d, set(v) { say('image', v); d.set.call(this, v); } });
    const a = Element.prototype.setAttribute; Element.prototype.setAttribute = function (k, v) { if (/^(src|attributionsrc)$/i.test(k)) say(`attribute ${k}`, v); return a.call(this, k, v); };
    const f = window.fetch; window.fetch = function (u, o) { say(`fetch${o?.keepalive ? ' keepalive' : ''}`, u, o?.body); return f.apply(this, arguments); };
    if (window.fetchLater) { window.fetchLater = function (u, o) { say(`fetchLater after ${o?.activateAfter}`, u, o?.body); const { activateAfter, ...rest } = o || {}; f(u, { ...rest, mode: 'no-cors' }).catch(() => {}); return { activated: true }; }; }
    const o = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u) { say('xhr', u); return o.apply(this, arguments); };
    const m = HTMLFormElement.prototype.submit; HTMLFormElement.prototype.submit = function () { say('form', this.action, new FormData(this)); return m.apply(this, arguments); };
    const n = Navigator.prototype.sendBeacon; Navigator.prototype.sendBeacon = function (u, b) { say('beacon', u, b); return n.apply(this, arguments); };
  });
  await c.addInitScript(() => { navigator.sendBeacon = (url, data) => { Promise.resolve(data instanceof Blob ? data.text() : typeof data === 'string' ? data : new URLSearchParams(data).toString()).then((body) => fetch(url, { method: 'POST', body, mode: 'no-cors' }).catch(() => {})); return true; }; });
  // What the page asks of Meta's pixel, and what the library does with it.
  await c.addInitScript(() => {
    window.__fb = []; const t0 = performance.now(); const say = (x) => window.__fb.push(`${Math.round(performance.now() - t0)}ms ${x}`); let wrapped = false, was = '';
    setInterval(() => {
      if (!wrapped && typeof window.fbq === 'function') { wrapped = true; const real = window.fbq; for (const a of real.queue || []) say(`queued ${JSON.stringify([...a]).slice(0, 170)}`); window.fbq = window._fbq = new Proxy(real, { apply(t, th, a) { say(`call ${JSON.stringify(a).slice(0, 170)}`); return Reflect.apply(t, th, a); } }); }
      if (!wrapped) return; let st = ''; try { st = JSON.stringify(window.fbq.getState?.().pixels?.map((p) => ({ sent: p.eventCount, user: Object.keys(p.userData || {}).join() }))); } catch (e) { st = e.message; }
      const now = `library ${window.fbq.callMethod ? 'in' : 'not in'}, waiting ${window.fbq.queue?.length}, ${st || ''}`; if (now !== was) { was = now; say(now); }
    }, 20);
  });
  if (init) await c.addInitScript(init);
  if (staff) await c.addCookies([{ name: '_imm_staff', value: '1', url: B }]);
  const page = await c.newPage(); page.on('pageerror', (e) => said.add(`page error: ${e.message.slice(0, 160)}`)); page.on('console', (m) => { if (/pixel|tiktok|gtm|duplicate/i.test(m.text())) said.add(`${m.type()}: ${m.text().slice(0, 200)}`); });
  const step = async (name, act, wait = 4200) => { at = name; try { await act(); } catch (e) { console.log(`   STEP FAILED ${name}: ${e.message.split('\n')[0].slice(0, 200)}`); } await page.waitForTimeout(wait); };
  const link = (href, exact = false) => page.evaluate(([h, e]) => { const l = [...document.querySelectorAll(e ? `a[href="${h}"]` : `a[href^="${h}"]`)].find((x) => x.getClientRects().length && new URL(x.href).pathname !== location.pathname); if (!l) throw new Error(`no link to ${h}`); l.click(); }, [href, exact]);
  const press = (name) => page.getByRole('button', { name, exact: true }).first().click({ timeout: 8000 });
  if (steps) await steps({ page, step, link, press, c }); else {
  if (label.includes('admin')) await step('admin page', async () => { await page.goto(`${B}/ci-admin`, { waitUntil: 'load', timeout: 90000 }); await page.mouse.move(200, 200); await page.mouse.wheel(0, 60); await page.locator('input[type=password]').first().waitFor({ timeout: 15000 }); }, 9000);
  await step('landing', async () => { await page.goto(`${B}/`, { waitUntil: 'load', timeout: 90000 }); await page.mouse.move(300, 300); await page.mouse.wheel(0, 60); if (phone) await page.touchscreen.tap(5, 400); }, 9000);
  await step('shop', () => link('/shop', true));
  await step('category', () => link('/collections/'));
  await step('back to the shop', () => page.goBack());
  await step('product', () => link('/product/table-ball-happy-winner'));
  await step('add to cart', () => press('Add to Cart'));
  await step('cart', () => link('/cart'));
  await step('checkout', () => page.locator('main').getByRole('button', { name: /checkout/i }).first().click({ timeout: 8000 }));
  await step('typing details', async () => {
    const f = (l) => page.getByLabel(l, { exact: true }); await f('Phone number').fill(`0151284564${++visits}`); await f('Email (optional)').fill('rahima@example.com'); await f('First name (optional)').fill('Rahima'); await f('Last name').fill('Khatun'); await f('Full address with thana').fill('House 1, Mirpur 10');
    await f('City').fill('Dhaka'); await f('City').blur();
  });
  await step('placing the order', async () => { await press('Complete order'); await page.waitForURL('**/order-confirmation**', { timeout: 15000 }).catch(() => page.waitForURL((x) => !x.pathname.startsWith('/checkout'), { timeout: 5000 })); }, 6000);
  await step('home after the order', () => link('/', true));
  await step('second product', async () => { await link('/product/'); });
  await step('Buy Now', () => press('Buy Now'), 5000);
  await step('WhatsApp', () => page.evaluate(() => { const l = [...document.querySelectorAll('a[href*="wa.me"], a[href*="whatsapp"]')].find((x) => x.getClientRects().length); if (!l) throw new Error('no WhatsApp link'); l.removeAttribute('target'); l.addEventListener('click', (e) => e.preventDefault()); l.click(); }));

  }
  console.log(`\n===== ${label} =====`);
  console.log(`== Google's container ran: ${await page.evaluate(() => Object.keys(window.google_tag_manager || {}).filter((k) => /^(GTM|G)-/.test(k)).join(' ') || 'no').catch((e) => e.message)}`);
  console.log(`== the order just placed: ${sql("SELECT CONCAT(o.order_id, ', ', o.customer_phone, ', browser details kept: ', IF(c.order_id IS NULL, 'no', 'yes')) FROM orders o LEFT JOIN purchase_context c ON c.order_id = o.order_id ORDER BY o.id DESC LIMIT 1")}`);
  const fb = await page.evaluate(() => window.__fb).catch((e) => [e.message]);
  let last = ''; for (const h of hits) { if (h.at !== last) { last = h.at; console.log(`-- ${h.at}`); } console.log(`   ${String(h.t).padStart(6)} ${h.via.padEnd(14)} ${h.name.padEnd(19)} id=${h.id ? h.id.slice(-8) : '-NONE-  '} ${[h.path, h.key, h.trigger && `trigger ${h.trigger}`, h.ids && `items ${h.ids}`, h.value !== '' && `value ${h.value}`, h.url, h.title && `"${h.title}"`, h.user && `[${h.user}]`].filter(Boolean).join(' ')}`); }
  const same = (n) => ({ Pageview: 'PageView' })[n] || n; const events = hits.filter((h) => !['TikTok browser'].includes(h.via) || h.path === 'pixel');
  for (const who of ['Meta', 'TikTok']) {
    const b = events.filter((h) => h.via === `${who} browser`), s = events.filter((h) => h.via === `${who} server`); const names = [...new Set([...b, ...s].map((h) => same(h.name)))];
    console.log(`== ${who}: browser copies / without an id / sent twice / server copies / server copies with a browser twin`);
    for (const n of names) { const x = b.filter((h) => same(h.name) === n), y = s.filter((h) => same(h.name) === n); const ids = x.map((h) => h.id).filter(Boolean); console.log(`   ${n.padEnd(19)} ${x.length} / ${x.length - ids.length} / ${ids.length - new Set(ids).size} / ${y.length} / ${y.filter((h) => ids.includes(h.id)).length}`); }
  }
  console.log(`== Google: ${JSON.stringify(Object.entries(hits.filter((h) => h.via === 'Google').reduce((a, h) => ({ ...a, [h.name]: (a[h.name] || 0) + 1 }), {})))}`);
  console.log(`== elsewhere: ${[...other].map(([k, n]) => `${k} x${n}`).join(', ')}`); for (const x of said) console.log(`== page said: ${x}`);
  console.log('== sent to Meta, as the page saw it:'); for (const x of await page.evaluate(() => window.__out).catch((e) => [e.message])) console.log(`   ${x}`);
  console.log('== Meta pixel in the page:'); for (const x of fb) console.log(`   ${x}`);
  await c.close();
}
// The first thing a visitor does is a tap that leads to another page: Google's container, which starts with that
// tap, must still say that the visit began on the page of the ad, with its utm_ words.
const AD = '/product/table-ball-happy-winner?utm_source=facebook&utm_medium=paid&utm_campaign=eid&fbclid=IwTEST123';
const tapFirst = (waiting) => async ({ page, step }) => {
  await step('landing from an ad', () => page.goto(`${B}${AD}`, { waitUntil: 'load', timeout: 90000 }), waiting);
  await step('first tap, on another product', async () => { const l = page.locator('a[href^="/product/"]:visible, a[href="/shop"]:visible').first(); await l.tap({ timeout: 8000 }); }, 9000);
  await step('then the cart', () => page.evaluate(() => { const l = [...document.querySelectorAll('a[href="/cart"]')].find((x) => x.getClientRects().length); l.click(); }), 5000);
};
// The order form that stands on the product page itself (the admin's tick), filled in without pressing Buy Now.
sql("ALTER TABLE products ADD COLUMN IF NOT EXISTS inline_checkout TINYINT(1) DEFAULT 0; UPDATE products SET inline_checkout = 1 WHERE id = 103");
const FORM = '/product/musical-bouncer';
const byHand = async ({ page, step, press }) => {
  await step('landing on the product from an ad', async () => { await page.goto(`${B}${FORM}?fbclid=IwTEST123`, { waitUntil: 'load', timeout: 90000 }); await page.mouse.wheel(0, 60); }, 9000);
  await step('scrolled to the form', () => page.getByLabel('Phone number', { exact: true }).scrollIntoViewIfNeeded(), 3000);
  await step('the first figure of the phone number', async () => { await page.getByLabel('Phone number', { exact: true }).click(); await page.keyboard.type('0'); }, 4000);
  await step('the rest of the form', async () => { const f = (l) => page.getByLabel(l, { exact: true }); await page.keyboard.type('1512845649'); await f('Last name').fill('Khatun'); await f('Full address with thana').fill('House 1, Mirpur 10'); await f('City').fill('Dhaka'); await f('City').blur(); }, 4000);
  await step('Buy Now after all', () => press('Buy Now'), 5000);
};
const buyNowFirst = async ({ page, step, press }) => {
  await step('landing on the product from an ad', async () => { await page.goto(`${B}${FORM}?fbclid=IwTEST123`, { waitUntil: 'load', timeout: 90000 }); await page.mouse.wheel(0, 60); }, 9000);
  await step('Buy Now', () => press('Buy Now'), 5000);
  await step('then the phone number', () => page.getByLabel('Phone number', { exact: true }).fill('01512845649'), 4000);
};
await visit('form filled directly', { steps: byHand });
await visit('form filled directly on a phone', { phone: true, steps: byHand });
await visit('form after Buy Now', { steps: buyNowFirst });
// The owner: signs in on the admin's own address, then looks at the shop on the customers' address.
const marks = async (c) => (await c.cookies()).filter((k) => k.name === '_imm_staff').map((k) => `${k.domain} = ${k.value}, ${Math.round((k.expires - Date.now() / 1000) / 86400)} days`).join(' | ') || 'none';
const owner = (oldMark) => async ({ page, step, press, c }) => {
  const { cookie } = JSON.parse(readFileSync('/tmp/login.json', 'utf8')); const A = 'http://office.immbd.example';
  await c.addCookies(cookie.split('; ').map((kv) => ({ name: kv.split('=')[0], value: kv.split('=')[1], url: A })));
  if (oldMark) await c.addCookies([{ name: '_imm_staff', value: '1', url: A }]); // as his browser has it now: on that address only
  await c.addInitScript(() => { if (location.hostname.startsWith('office.')) localStorage.setItem('imegamart_admin', JSON.stringify({ id: 1, email: 'owner@example.test', name: 'Owner', role: 'admin', expiresAt: Date.now() + 36e5 })); });
  console.log(`   marks before: ${await marks(c)}`);
  await step('the admin, already signed in', async () => { await page.goto(`${A}/ci-admin`, { waitUntil: 'load', timeout: 90000 }); await page.mouse.move(200, 200); await page.mouse.wheel(0, 60); }, 9000);
  console.log(`   marks after the admin page (${new URL(page.url()).pathname}): ${await marks(c)}`);
  await step('the shop as customers open it', async () => { await page.goto(`${B}${FORM}?fbclid=IwTEST123`, { waitUntil: 'load', timeout: 90000 }); await page.mouse.move(300, 300); await page.mouse.wheel(0, 60); }, 9000);
  await step('Buy Now', () => press('Buy Now'), 5000);
  await step('typing', () => page.getByLabel('Phone number', { exact: true }).fill('01512845649'), 4000);
  console.log(`   counted as the shop's own on the shop's address: ${await page.evaluate(() => window.__immStaff)}`);
};
await visit('owner with the old mark', { gateway: true, steps: owner(true) });
await visit('owner in a new browser', { gateway: true, phone: true, steps: owner(false) });
await visit('first touch is a tap on a link', { phone: true, steps: tapFirst(2500) });
await visit('first touch is a tap on a link, very soon', { phone: true, steps: tapFirst(600) });
await visit('first touch is a tap on a link, container of Cloudflare', { phone: true, gateway: true, steps: tapFirst(2500) });
await visit('as live');
await visit('as live, phone', { phone: true });
await visit('as live, with the container Cloudflare adds', { gateway: true });
await visit('an admin has signed in on this browser', { gateway: true, staff: true });
await visit('an admin has signed in on this phone', { gateway: true, staff: true, phone: true });
await browser.close(); process.exit(0);
