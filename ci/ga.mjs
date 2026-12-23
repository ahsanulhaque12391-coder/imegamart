// The real tag container's scroll listener against this shop. Chrome can reach only the shop and the tag
// library itself; every other address does not resolve, so no event reaches Google, Meta or TikTok.
import { execSync } from 'node:child_process';
import { chromium } from '@playwright/test';
const sql = (q) => execSync('docker exec -i db mariadb -uroot imegamart_local', { input: q }).toString();
sql(`INSERT INTO site_settings (setting_key, setting_value) VALUES ('tracking_config', '{"gtmEnabled":true,"gtmId":"GTM-T6WG27D3","ga4Enabled":true,"ga4Id":"G-8FT8N01G1W"}') ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`);
const B = 'http://immbd.example';
const browser = await chromium.launch({ channel: 'chrome', args: ['--host-resolver-rules=MAP immbd.example 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE www.googletagmanager.com', '--unsafely-treat-insecure-origin-as-secure=http://immbd.example'] });
const watch = () => {
  window.__t = []; const t0 = performance.now(); const say = (what) => window.__t.push(`${Math.round(performance.now() - t0)}ms ${what} y=${Math.round(scrollY)} view=${innerHeight} page=${document.documentElement ? document.documentElement.scrollHeight : 0} ${location.pathname}`);
  const p = history.pushState; history.pushState = function (...a) { const r = p.apply(this, a); say('address changed'); return r; };
  addEventListener('scroll', () => say('scroll'), { passive: true }); addEventListener('click', () => say('click'), true);
  let h = 0; const f = () => { const n = document.documentElement?.scrollHeight; if (n !== h) { h = n; say('height'); } requestAnimationFrame(f); }; requestAnimationFrame(f);
  const hook = () => { const d = window.dataLayer; if (!d || d.__seen) return; d.__seen = 1; const push = d.push; d.push = function (...a) { for (const e of a) if (e && ['gtm.scrollDepth', 'page_view', 'view_item'].includes(e.event)) say(`** ${e.event}`); return push.apply(this, a); }; }; setInterval(hook, 5);
};
let wrong = 0, seen = 0, missed = 0;
for (const [w, h, phone] of [[1536, 674, false], [390, 780, true]]) for (const latency of [0, 120, 400]) {
  const c = await browser.newContext({ viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone });
  await c.route((u) => u.hostname !== 'immbd.example' && !/^\/(gtm\.js|gtag\/(js|destination))/.test(u.pathname), (r) => r.abort());
  await c.addInitScript(watch); const page = await c.newPage(); page.on('pageerror', (e) => console.log('page error:', e.message.slice(0, 160))); const cdp = await c.newCDPSession(page); await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: latency ? 200000 : -1, uploadThroughput: latency ? 100000 : -1 });
  await page.goto(B + '/', { waitUntil: 'load', timeout: 90000 }); await page.mouse.move(w / 2, h / 2); await page.mouse.wheel(0, 40);
  const ready = await page.waitForFunction(() => window.google_tag_manager && Object.keys(window.google_tag_manager).some((k) => k.startsWith('G-')), null, { timeout: 30000 }).then(() => true, () => false);
  await page.waitForTimeout(2500);
  const go = async (what, open, down = 0.6, up = 0) => {
    if (down) for (const part of [down / 2, down]) { await page.evaluate((x) => window.scrollTo({ top: document.documentElement.scrollHeight * x - innerHeight, behavior: 'instant' }), part); await page.waitForTimeout(450); }
    if (up) { await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), up); await page.waitForTimeout(450); }
    const n = await page.evaluate(() => window.__t.length);
    if (open === 'back') await page.goBack({ waitUntil: 'commit' });
    else if (open === 'buy' || open === 'add') await page.evaluate((name) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === name).click(), open === 'buy' ? 'Buy Now' : 'Add to Cart');
    else if (!(await page.evaluate((h) => { const l = [...document.querySelectorAll(`a[href^="${h}"]`)].filter((x) => x.getClientRects().length && new URL(x.href).pathname !== location.pathname); const x = l[Math.floor(l.length / 2)]; x?.click(); return Boolean(x); }, open))) { console.log(`no link for ${what} on ${page.url()}`); return; }
    await page.waitForTimeout(700); await page.evaluate(() => window.scrollBy({ top: 60, behavior: 'instant' })); // a small first scroll of a reader
    await page.waitForTimeout(3000 + latency * 4);
    const t = await page.evaluate((k) => window.__t.slice(k), n); const at = t.findIndex((x) => x.includes('gtm.scrollDepth')); wrong += at >= 0 ? 1 : 0; seen++;
    console.log(`${at >= 0 ? 'WRONG' : 'ok   '} ${w}px, ${latency} ms: ${what}${at < 0 ? '' : ', counted as 90% read'}`); if (at >= 0) console.log(t.slice(Math.max(0, at - 6), at + 3).map((x) => `        ${x}`).join('\n'));
  };
  console.log(`-- ${w}px, ${latency} ms, tag container ${ready ? 'running' : 'NOT running'}`);
  await go('home to a product', '/product/');
  await go('product to another product', '/product/');
  { // reading a page to its real end must still count
    const n = await page.evaluate(() => window.__t.length); for (const y of [0.3, 0.6, 1]) { await page.evaluate((x) => window.scrollTo({ top: document.documentElement.scrollHeight * x, behavior: 'instant' }), y); await page.waitForTimeout(500); }
    await page.waitForTimeout(800); const t = await page.evaluate((k) => window.__t.slice(k), n); const got = t.filter((x) => x.includes('gtm.scrollDepth')).length; if (got !== 1) missed++; console.log(`${got === 1 ? 'ok   ' : 'WRONG'} ${w}px, ${latency} ms: a product read to its real end is counted ${got} time(s)`);
  }
  await go('product to the checkout, with Buy Now', 'buy');
  await go('back to the product', 'back');
  await go('something into the cart', 'add', 0);
  await go('product to the cart, without any scroll', '/cart', 0);
  await go('cart back to the product', 'back', 0);
  await go('product to the cart, after some scrolling', '/cart', 0.6);
  await go('cart back to the product again', 'back', 0);
  await go('product to the shop', '/shop');
  await go('shop to a product, after scrolling down and up again', '/product/', 0.75, 200);
  await go('back to the shop', 'back');
  await go('shop to the cart', '/cart');
  await go('back again', 'back', 0.9);
  await c.close();
}
console.log(`${seen} page changes, ${wrong} wrongly counted as 90% read, ${missed} real readings missed`); process.exit(0);
