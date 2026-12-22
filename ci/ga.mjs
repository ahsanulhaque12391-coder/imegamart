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
let wrong = 0;
for (const [w, h, phone] of [[1536, 674, false], [390, 780, true]]) for (const latency of [0, 120, 400]) {
  const c = await browser.newContext({ viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone });
  await c.route((u) => u.hostname !== 'immbd.example' && !/^\/(gtm\.js|gtag\/(js|destination))/.test(u.pathname), (r) => r.abort());
  await c.addInitScript(watch); const page = await c.newPage(); page.on('pageerror', (e) => console.log('page error:', e.message.slice(0, 160))); const cdp = await c.newCDPSession(page); await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: latency ? 200000 : -1, uploadThroughput: latency ? 100000 : -1 });
  await page.goto(B + '/', { waitUntil: 'load', timeout: 90000 }); await page.mouse.move(w / 2, h / 2); await page.mouse.wheel(0, 40);
  const ready = await page.waitForFunction(() => window.google_tag_manager && Object.keys(window.google_tag_manager).some((k) => k.startsWith('G-')), null, { timeout: 30000 }).then(() => true, () => false);
  await page.waitForTimeout(2500);
  const go = async (what, link) => {
    const a = page.locator(link).last(); if (!(await a.count())) { console.log('no link for:', what, page.url(), (await page.locator('body').innerText()).slice(0, 200).replace(/\s+/g, ' ')); await page.screenshot({ path: `${process.argv[2]}/ga-stuck.png` }); return; } await a.scrollIntoViewIfNeeded(); await page.waitForTimeout(900);
    const n = await page.evaluate(() => window.__t.length); await a.click({ position: { x: 20, y: 20 } }); await page.waitForTimeout(3500 + latency * 4);
    const t = (await page.evaluate((k) => window.__t.slice(k), n)); const at = t.findIndex((x) => x.includes('gtm.scrollDepth')); const pv = t.findIndex((x) => x.includes('page_view')); const bad = at >= 0 && (pv < 0 || at < pv); wrong += bad ? 1 : 0;
    console.log(`${bad ? 'WRONG' : 'ok   '} ${w}px, ${latency} ms: ${what}${at < 0 ? ', no scroll event' : `, scroll event ${bad ? 'before' : 'after'} the page view`}`); if (bad || process.env.ALL) console.log(t.slice(0, 40).map((x) => `        ${x}`).join('\n'));
  };
  console.log(`-- ${w}px, ${latency} ms, tag container ${ready ? 'running' : 'NOT running'}`);
  await go('home to a product', 'main a[href^="/product/"]:visible');
  await go('product to another product', 'main a[href^="/product/"]:visible');
  await go('product to the shop', 'main a[href="/shop"]:visible, a[href="/shop"]:visible');
  await go('shop to a product', 'main a[href^="/product/"]:visible');
  await c.close();
}
console.log(`scroll events before the page view: ${wrong}`); process.exit(0);
