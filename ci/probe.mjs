// Why does the end of the checkout not count? Same rules as landing.mjs: nothing reaches Google, Meta or TikTok.
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
const WEB = '/tmp/site/public_html', B = 'http://immbd.example';
const sql = (q) => execSync('docker exec -i db mariadb -uroot imegamart_local', { input: q }).toString();
sql(`INSERT INTO site_settings (setting_key, setting_value) VALUES ('tracking_config', '{"gtmEnabled":true,"gtmId":"GTM-T6WG27D3","ga4Enabled":true,"ga4Id":"G-8FT8N01G1W"}') ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`);
const slug = sql(`SELECT slug FROM products WHERE stock > 0 AND (variants IS NULL OR variants = '[]') ORDER BY id LIMIT 1`).trim().split('\n').pop();
writeFileSync(`${WEB}/ci-tag.js`, await (await fetch('https://www.googletagmanager.com/gtm.js?id=GTM-T6WG27D3')).text());
const start = `<script>(function(w,d,s,l){w[l]=w[l]||[];(function(){w[l].push(arguments);})('set','developer_id.dY2E1Nz',true);var f=d.getElementsByTagName(s)[0],j=d.createElement(s);j.async=true;j.src='/ci-tag.js';f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer');</script>`;
const html = readFileSync(`${WEB}/index.html`, 'utf8'); writeFileSync(`${WEB}/index.html`, html.replace(/<head[^>]*>/, (m) => m + start));
const browser = await chromium.launch({ channel: 'chrome', args: ['--host-resolver-rules=MAP immbd.example 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE www.googletagmanager.com', '--unsafely-treat-insecure-origin-as-secure=http://immbd.example'] });
const watch = () => { window.__t = []; window.__hits = []; const seen = new Set(); setInterval(() => { for (const e of window.dataLayer || []) if (e && !seen.has(e)) { seen.add(e); window.__t.push(`${Math.round(performance.now())} ${e.event || `${e[0]}:${typeof e[1] === 'string' ? e[1] : ''}`} (y ${Math.round(scrollY)}, screen ${innerHeight}, page ${document.documentElement.scrollHeight})`); } }, 4); };
for (const [w, h] of [[390, 780], [1536, 730]]) for (const what of ['/track-order', '/checkout', '/checkout with a product', '/cart with a product']) {
  const c = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 900, hasTouch: w < 900 }), hits = [];
  await c.route((u) => u.hostname !== 'immbd.example' && !/^\/(gtm\.js|gtag\/(js|destination))/.test(u.pathname), (r) => { const u = new URL(r.request().url()); if (/\/g\/collect/.test(u.pathname)) hits.push([u.searchParams.get('en'), ...(r.request().postData() || '').split('\n').map((l) => (l.match(/(?:^|&)en=([^&]+)/) || [])[1])].filter(Boolean).join('+') + ' on ' + String(u.searchParams.get('dl')).replace('http://immbd.example', '')); return r.abort(); });
  await c.addInitScript(watch); const p = await c.newPage(); p.on('pageerror', (e) => console.log('page error:', e.message.slice(0, 160)));
  if (what.includes('with')) { await p.goto(`${B}/product/${slug}`); await p.getByRole('button', { name: 'Add to Cart', exact: true }).first().click(); await p.waitForTimeout(1200); }
  await p.goto(B + what.split(' ')[0], { waitUntil: 'load' }); await p.waitForFunction(() => window.google_tag_manager && Object.keys(window.google_tag_manager).some((k) => k.startsWith('G-')), null, { timeout: 30000 }).catch(() => console.log('tag did not start')); await p.waitForTimeout(3500);
  const n = await p.evaluate(() => window.__t.length), n2 = hits.length;
  await p.evaluate(async () => { const end = () => document.documentElement.scrollHeight - innerHeight; for (let i = 0; i < 90 && scrollY < end() - 2; i++) { window.scrollTo({ top: Math.min(end(), scrollY + Math.max(30, end() / 14)), behavior: 'instant' }); await new Promise((r) => setTimeout(r, 90)); } });
  await p.waitForTimeout(6000); const t = await p.evaluate(() => window.__t), z = await p.evaluate(() => ({ y: Math.round(scrollY), screen: innerHeight, page: document.documentElement.scrollHeight, path: location.pathname }));
  console.log(`== ${w}px ${what}`); console.log(t.map((x, i) => `   ${i >= n ? 'after scrolling ' : ''}${x}`).join('\n')); console.log(`   end: ${JSON.stringify(z)}`); console.log(`   sent before scrolling: ${hits.slice(0, n2).join(' | ')}`); console.log(`   sent after scrolling: ${hits.slice(n2).join(' | ')}`); await c.close();
}
process.exit(0);
