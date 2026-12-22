// Does merely opening a page count as "scrolled 90%"? Google's own container starts with the page here, the way
// Cloudflare's tag gateway adds it on the live shop. Chrome reaches only the shop and the tag library, so no event
// goes to Google, Meta or TikTok. The same build is measured twice: with the old skeleton heights put back, then as it is.
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
const R = process.argv[2] || '.', WEB = '/tmp/site/public_html', B = 'http://immbd.example';
const sql = (q) => execSync('docker exec -i db mariadb -uroot imegamart_local', { input: q }).toString();
sql(`INSERT INTO site_settings (setting_key, setting_value) VALUES ('tracking_config', '{"gtmEnabled":true,"gtmId":"GTM-T6WG27D3","ga4Enabled":true,"ga4Id":"G-8FT8N01G1W"}') ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`);
const slug = sql(`SELECT slug FROM products WHERE stock > 0 ORDER BY id LIMIT 1`).trim().split('\n').pop();
writeFileSync(`${WEB}/ci-tag.js`, await (await fetch('https://www.googletagmanager.com/gtm.js?id=GTM-T6WG27D3')).text());
const start = `<script>(function(w,d,s,l){w[l]=w[l]||[];(function(){w[l].push(arguments);})('set','developer_id.dY2E1Nz',true);var f=d.getElementsByTagName(s)[0],j=d.createElement(s);j.async=true;j.src='/ci-tag.js';f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer');</script>`;
const html = readFileSync(`${WEB}/index.html`, 'utf8'), app = readdirSync(`${WEB}/assets`).find((f) => /^index-.*\.js$/.test(f) && html.includes(f)), js = readFileSync(`${WEB}/assets/${app}`, 'utf8');
if (!html.includes('min-height:150vh') || !js.includes('min-h-[50dvh]')) { console.log('the change is not in this build'); process.exit(1); }
const put = (now) => {
  writeFileSync(`${WEB}/index.html`, (now ? html : html.replaceAll('min-height:150vh', 'min-height:100vh')).replace(/<head[^>]*>/, (m) => m + start));
  writeFileSync(`${WEB}/assets/${app}`, now ? js : js.replaceAll('min-h-[50dvh]', 'hidden'));
};
const browser = await chromium.launch({ channel: 'chrome', args: ['--host-resolver-rules=MAP immbd.example 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE www.googletagmanager.com', '--unsafely-treat-insecure-origin-as-secure=http://immbd.example'] });
const watch = () => {
  window.__t = []; const say = (what) => { const h = document.documentElement ? document.documentElement.scrollHeight : 0, r = document.getElementById('root')?.firstElementChild; window.__t.push({ at: Math.round(performance.now()), what, y: Math.round(scrollY), view: innerHeight, page: h, stage: !r ? '-' : r.getAttribute('aria-hidden') ? 'skeleton' : document.querySelector('footer') ? 'page' : 'app, no footer yet' }); };
  const seen = new Set(); setInterval(() => { for (const e of window.dataLayer || []) if (e && e.event && !seen.has(e)) { seen.add(e); if (['gtm.load', 'gtm.scrollDepth', 'page_view'].includes(e.event)) say(e.event); } }, 4);
};
const sizes = [[360, 740], [390, 664], [412, 846], [820, 1180], [1536, 730]], paths = ['/', `/product/${slug}`, '/shop', '/checkout', '/track-order'];
const one = async (w, h, latency, path) => {
  const phone = w < 900, c = await browser.newContext({ viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone });
  try {
    await c.route((u) => u.hostname !== 'immbd.example' && !/^\/(gtm\.js|gtag\/(js|destination))/.test(u.pathname), (r) => r.abort());
    await c.addInitScript(watch); const page = await c.newPage(), cdp = await c.newCDPSession(page);
    await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: latency ? 200000 : -1, uploadThroughput: latency ? 100000 : -1 });
    if (phone) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 3 });
    await page.goto(B + path, { waitUntil: 'load', timeout: 90000 });
    const ready = await page.waitForFunction(() => window.google_tag_manager && Object.keys(window.google_tag_manager).some((k) => k.startsWith('G-')), null, { timeout: 40000 }).then(() => true, () => false);
    await page.waitForTimeout(2500 + latency * 3);
    const t = await page.evaluate(() => window.__t), hit = t.find((x) => x.what === 'gtm.scrollDepth'), load = t.find((x) => x.what === 'gtm.load');
    // reading this page to its real end must still count, once
    const n = t.length; await page.evaluate(async () => { const end = () => document.documentElement.scrollHeight - innerHeight; for (let i = 0; i < 90 && scrollY < end() - 2; i++) { window.scrollTo({ top: Math.min(end(), scrollY + Math.max(30, end() / 14)), behavior: 'instant' }); await new Promise((r) => setTimeout(r, 90)); } });
    await page.waitForTimeout(900); const end = (await page.evaluate((k) => window.__t.slice(k), n)).filter((x) => x.what === 'gtm.scrollDepth').length;
    return { w, h, latency, path, ready, hit, load, end };
  } catch (e) { return { w, h, latency, path, error: e.message.split('\n')[0].slice(0, 140) }; } finally { await c.close(); }
};
for (const now of [false, true]) {
  put(now); const jobs = []; for (const latency of [0, 150, 400]) for (const [w, h] of sizes) for (const path of paths) jobs.push([w, h, latency, path]);
  const out = []; await Promise.all([1, 2, 3].map(async () => { while (jobs.length) out.push(await one(...jobs.shift())); }));
  const ok = out.filter((o) => !o.error && o.ready), bad = ok.filter((o) => o.hit), lost = ok.filter((o) => !o.hit && o.end !== 1);
  console.log(`== ${now ? 'NEW' : 'OLD'} skeleton: ${out.length} pages opened, ${ok.length} with the tag running; ${bad.length} counted as 90% read without any scroll; ${lost.length} real readings not counted once`);
  for (const [w, h] of sizes) console.log(`   ${w}x${h}: ` + paths.map((p) => { const a = ok.filter((o) => o.w === w && o.h === h && o.path === p); return `${p.startsWith('/product') ? '/product' : p} ${a.filter((o) => o.hit).length}/${a.length}`; }).join('  '));
  for (const o of bad.slice(0, 40)) console.log(`   wrong ${o.w}x${o.h} ${o.latency}ms ${o.path}: at ${o.hit.at} ms, ${o.hit.stage}, screen ${o.hit.view} of page ${o.hit.page}`);
  for (const o of lost) console.log(`   end not counted once ${o.w}x${o.h} ${o.latency}ms ${o.path}: ${o.end}`);
  for (const o of out.filter((o) => o.error || !o.ready)) console.log(`   not measured ${o.w}x${o.h} ${o.latency}ms ${o.path}: ${o.error || 'tag did not start'}`);
  if (now) for (const s of ['skeleton', 'app, no footer yet', 'page']) console.log(`   the tag asked while the visitor saw "${s}": ${ok.filter((o) => o.load && o.load.stage === s).length} times`);
}
// What the visitor sees in the first moment must be the same as before, to the pixel.
for (const [w, h] of [[390, 780], [1536, 730]]) for (const path of ['/', `/product/${slug}`, '/checkout']) {
  const shots = []; for (const now of [false, true]) { put(now); const c = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 900 }); await c.route(/\/assets\/index-.*\.js|ci-tag\.js/, (r) => r.abort()); const page = await c.newPage(); await page.goto(B + path); await page.waitForTimeout(700); shots.push(await page.screenshot({ path: `${R}/first-${w}-${path.replace(/\W+/g, '_')}-${now ? 'new' : 'old'}.png` })); await c.close(); }
  console.log(`first sight ${w}px ${path}: ${shots[0].equals(shots[1]) ? 'the same picture as before' : 'DIFFERENT'}`);
}
process.exit(0);
