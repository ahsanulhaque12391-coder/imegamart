// Looks at every public page the way phones and computers show it. Reads only: nothing is ordered or sent.
// The browser carries the shop's own mark (_imm_staff), so no ad or analytics platform counts these visits.
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const B = (process.env.BASE || 'https://immbd.com').replace(/\/$/, ''); const OUT = process.argv[2];
const PART = Number(process.env.PART || 0), PARTS = Number(process.env.PARTS || 1);
const AXE = (() => { try { return readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); } catch { return ''; } })();
const HOST = new URL(B).hostname;
const mark = { name: '_imm_staff', value: '1', domain: HOST, path: '/', secure: B.startsWith('https'), sameSite: 'Lax' };
const say = (...a) => console.log(...a);
const short = (u) => String(u).replace(B, '').replace(/^https?:\/\//, '').slice(0, 110);

const ANY = process.env.INSECURE ? { ignoreHTTPSErrors: true } : {}; const browser = await chromium.launch({ channel: 'chrome' });
const size = (w) => (w < 700 ? { viewport: { width: w, height: w < 400 ? 740 : 823 }, deviceScaleFactor: 2.6, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' }
  : { viewport: { width: w, height: 900 }, deviceScaleFactor: 1 });
async function open(w, extra) {
  const c = await browser.newContext({ ...size(w), ...ANY }); await c.addCookies([mark]);
  // Not shown to customers as "viewing now", and no relay is called at all.
  await c.route(/product-presence|\/api\/track\/|\/g\/collect|\/g\/c\?/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"success":true,"viewers":0}' }));
  await c.addInitScript(() => {
    window.__cls = 0; window.__shifts = []; window.__lcp = null; window.__loaf = []; window.__ev = [];
    const look = (type, fn, o = {}) => { try { new PerformanceObserver((l) => l.getEntries().forEach(fn)).observe({ type, buffered: true, ...o }); } catch { /* not supported */ } };
    const name = (n) => (n && n.nodeType === 1 ? `${n.tagName.toLowerCase()}.${String(n.className?.baseVal ?? n.className).slice(0, 50)} "${(n.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"` : String(n && n.nodeName));
    look('layout-shift', (e) => { if (!e.hadRecentInput) { window.__cls += e.value; if (e.value > 0.0005) window.__shifts.push(`${e.value.toFixed(4)} at ${Math.round(e.startTime)} ms: ${(e.sources || []).slice(0, 2).map((s) => name(s.node)).join(' + ')}`); } });
    look('largest-contentful-paint', (e) => { window.__lcp = { ms: Math.round(e.startTime), el: name(e.element), size: e.size }; });
    look('long-animation-frame', (e) => { for (const s of e.scripts || []) window.__loaf.push([s.sourceURL || s.invoker || '?', Math.round(s.duration), Math.round(s.forcedStyleAndLayoutDuration || 0), Math.round(s.startTime)]); });
    look('event', (e) => { if (e.interactionId) window.__ev.push([e.name, Math.round(e.duration), Math.round(e.processingStart - e.startTime), Math.round(e.processingEnd - e.processingStart)]); }, { durationThreshold: 16 });
  });
  const page = await c.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(`error ${String(e).slice(0, 160)}`));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`console ${m.text().slice(0, 170)}`); });
  page.on('response', (r) => { if (r.status() >= 400 && !/cdn-cgi/.test(r.url())) errs.push(`${r.status()} ${short(r.url())}`); });
  if (extra) await extra(page, c);
  return { c, page, errs };
}
const settle = async (page) => { await page.waitForLoadState('networkidle', { timeout: 7000 }).catch(() => {}); await page.waitForTimeout(500); };
const walk = async (page) => { // to the foot and back, as a reader does
  await page.evaluate(async () => { const h = () => document.documentElement.scrollHeight; for (let y = 0, n = 0; y < h() && n < 60; y += innerHeight * 0.8, n++) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } await new Promise((r) => setTimeout(r, 400)); scrollTo(0, 0); await new Promise((r) => setTimeout(r, 200)); });
};
// What does not fit: wider than the screen, cut text, one thing on top of another, too small to read or tap.
const layout = (page) => page.evaluate(() => {
  const vw = document.documentElement.clientWidth, out = []; const seen = (el) => { const s = getComputedStyle(el), r = el.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 && r.width > 1 && r.height > 1; };
  const nm = (el) => `${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute('aria-label') || el.alt || '').trim().replace(/\s+/g, ' ').slice(0, 42)}" .${String(el.className?.baseVal ?? el.className).slice(0, 46)}`;
  const over = document.scrollingElement.scrollWidth - innerWidth; if (over > 1) out.push(`page is ${over} px wider than the screen`);
  const boxed = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (['auto', 'scroll', 'hidden', 'clip'].includes(getComputedStyle(p).overflowX)) return true; return false; };
  let n = 0; const tiny = new Set(), cut = new Set(), off = new Set();
  for (const el of document.querySelectorAll('body *')) {
    if (++n > 6000) break; if (el.closest('script, style, noscript, .sr-only, .skip-link, svg')) continue; if (!seen(el)) continue;
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    if ((r.right > vw + 1.5 || r.left < -1.5) && !boxed(el) && s.position !== 'fixed') off.add(nm(el));
    const own = [...el.childNodes].some((k) => k.nodeType === 3 && k.data.trim()); if (!own) continue;
    if (parseFloat(s.fontSize) < 11) tiny.add(`${parseFloat(s.fontSize)} px: ${nm(el)}`);
    if (s.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1 && !['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) cut.add(nm(el));
    if (s.overflowY === 'hidden' && el.scrollHeight > el.clientHeight + 3 && s.webkitLineClamp === 'none') cut.add(`height ${nm(el)}`);
  }
  // Something fixed over a button or a price at rest.
  const fixed = [...document.querySelectorAll('body *')].filter((el) => { const s = getComputedStyle(el); return s.position === 'fixed' && s.pointerEvents !== 'none' && (el.textContent.trim() || el.querySelector('svg, img')) && seen(el) && el.getBoundingClientRect().width < vw * 0.9; });
  const under = new Set(); for (const f of fixed) { const a = f.getBoundingClientRect(); for (const el of document.querySelectorAll('a[href], button, input, select, h1, h2')) { if (f.contains(el) || el.contains(f) || !seen(el)) continue; const b = el.getBoundingClientRect(); const x = Math.min(a.right, b.right) - Math.max(a.left, b.left), y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); if (x > 6 && y > 6 && getComputedStyle(el).position !== 'fixed' && !el.closest('[class*=fixed]')) under.add(`${nm(f)} over ${nm(el)}`); } }
  for (const [k, v] of [['off the screen', off], ['cut text', cut], ['text under 11 px', tiny], ['covered at rest', under]]) if (v.size) out.push(`${k} (${v.size}): ${[...v].slice(0, 4).join(' ; ')}`);
  return out;
});
const facts = (page) => page.evaluate(() => {
  const q = (s) => document.querySelector(s); const im = [...document.images];
  const big = im.filter((i) => i.complete && i.naturalWidth > 200 && i.clientWidth > 0 && i.naturalWidth > i.clientWidth * devicePixelRatio * 1.6).map((i) => `${(i.currentSrc || i.src).split('/').pop().slice(0, 50)} ${i.naturalWidth} for ${Math.round(i.clientWidth * devicePixelRatio)}`);
  return { title: document.title, desc: (q('meta[name="description"]')?.content || '').length, robots: q('meta[name="robots"]')?.content || '', canon: (q('link[rel="canonical"]')?.href || '').replace(location.origin, ''), h1: [...document.querySelectorAll('h1')].map((h) => h.textContent.trim().slice(0, 60)),
    broken: im.filter((i) => i.complete && !i.naturalWidth && (i.currentSrc || i.src)).map((i) => (i.currentSrc || i.src).slice(-70)), noSize: im.filter((i) => !i.getAttribute('width') && !i.closest('[class*=aspect]') && getComputedStyle(i).position !== 'absolute').length, big: [...new Set(big)].slice(0, 6),
    ids: (() => { const c = {}; for (const e of document.querySelectorAll('[id]')) c[e.id] = (c[e.id] || 0) + 1; return Object.keys(c).filter((k) => c[k] > 1).slice(0, 5); })(),
    links: [...new Set([...document.querySelectorAll('a[href]')].map((a) => a.href))], imgs: [...new Set(im.map((i) => i.currentSrc || i.src).filter(Boolean))],
    ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => { try { const d = JSON.parse(s.textContent); return [].concat(d['@graph'] || d).map((x) => x['@type']).join('+'); } catch { return 'BROKEN'; } }).join(', '), nodes: document.querySelectorAll('*').length };
});
const axe = async (page) => { if (!AXE) return ['axe is not installed here']; await page.evaluate(AXE); return page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } })).violations.map((v) => `${v.id} [${v.impact}] ${v.nodes.length}: ${v.nodes.slice(0, 5).map((n) => `${n.html.replace(/\s+/g, ' ').slice(0, 110)}${n.any?.[0]?.data?.contrastRatio ? ` {${n.any[0].data.fgColor} on ${n.any[0].data.bgColor} ${n.any[0].data.contrastRatio}}` : ''}`).join(' ~ ')}`)); };

// ── the list of pages: the sitemap's own, and those it leaves out ──
const map = await (await browser.newContext(ANY)).request.get(`${B}/sitemap.xml`).then((r) => r.text());
const fromMap = [...map.matchAll(/<loc>([^<]+)/g)].map((m) => m[1].replace(/&amp;/g, '&').replace(/^https?:\/\/[^/]+/, ''));
const all = [...new Set([...fromMap, ...(process.env.PAGES || '').split(' ').filter(Boolean), '/cart', '/checkout', '/login', '/wishlist', '/compare', '/shop?offer=1', '/shop?search=walker', '/order-confirmed', '/no-such-page'])];
const mine = all.filter((_, i) => i % PARTS === PART); if (!PART) say(`pages: ${all.length}; in the sitemap ${fromMap.length}\n${all.join('\n')}`);
const links = new Set(), images = new Set(), result = [];

for (const path of mine) {
  const row = { path, layout: {}, errs: new Set() }; const at = {}; say(`\n== ${path}`);
  for (const [w, more] of [[360, [320, 344, 375, 390]], [412, [430, 480, 540]], [768, [600, 820, 912]], [1280, [1024, 1180, 1366, 1536, 1920]]]) {
    const { c, page, errs } = await open(w);
    try {
      const res = await page.goto(B + path, { waitUntil: 'load', timeout: 45000 }); if (w === 360) { row.status = res.status(); say(`status ${row.status}`); }
      await settle(page); await walk(page); await settle(page);
      const m = await page.evaluate(() => ({ cls: +window.__cls.toFixed(4), shifts: window.__shifts.slice(0, 4), lcp: window.__lcp }));
      say(`${w}px: CLS ${m.cls}${m.shifts.length ? ` (${m.shifts.join(' | ')})` : ''}; largest: ${m.lcp?.el?.slice(0, 100)}`);
      if (w === 360) { row.facts = await facts(page); row.facts.links.forEach((l) => links.add(l)); row.facts.imgs.forEach((l) => images.add(l)); const { links: L, imgs, ...f } = row.facts; say(JSON.stringify({ ...f, links: L.length, imgs: imgs.length })); }
      for (const x of [w, ...more]) { if (x !== w) { await page.setViewportSize({ width: x, height: x < 700 ? 760 : 900 }); await page.waitForTimeout(350); } const bad = await layout(page); row.layout[x] = bad; bad.forEach((b) => { const k = b.replace(/\d+ px wider/, 'px wider'); (at[k] ||= []).push(x); }); }
      if (w === 360) await page.screenshot({ path: `${OUT}/shot-${path.replace(/[^a-z0-9]+/gi, '_').slice(0, 50)}-360.jpg`, type: 'jpeg', quality: 45, fullPage: true }).catch(() => {});
      if (w === 412 || w === 1280) { await page.setViewportSize({ width: w, height: 823 }); await page.waitForTimeout(200); const a = await axe(page); row[`axe${w}`] = a; a.forEach((v) => say(`  axe ${w}: ${v}`)); }
    } catch (e) { say(`  could not finish at ${w}: ${String(e).slice(0, 160)}`); }
    errs.forEach((e) => row.errs.add(e)); await c.close();
  }
  for (const [k, w] of Object.entries(at)) say(`  ${w.join(',')}px ${k}`);
  if (row.errs.size) say(`  errors: ${[...row.errs].slice(0, 6).join(' | ')}`);
  result.push({ ...row, errs: [...row.errs], facts: row.facts && { ...row.facts, links: undefined, imgs: undefined } });
}

// ── every link and picture on those pages ──
say('\n== links');
const rq = (await browser.newContext(ANY)).request; const bad = [];
for (const u of [...links].filter((l) => l.startsWith(B)).sort()) { const r = await rq.get(u, { headers: { Cookie: '_imm_staff=1' }, maxRedirects: 0 }).catch((e) => ({ status: () => String(e).slice(0, 60), headers: () => ({}) })); if (r.status() !== 200) bad.push(`${r.status()} ${short(u)}${r.headers().location ? ` -> ${short(r.headers().location)}` : ''}`); }
say(`own links ${[...links].filter((l) => l.startsWith(B)).length}, not 200: ${bad.length ? `\n${bad.join('\n')}` : 'none'}`);
say(`links to other sites: ${[...links].filter((l) => !l.startsWith(B)).map((l) => l.slice(0, 90)).join(' ; ')}`);
let heavy = []; for (const u of [...images].filter((l) => l.startsWith(B))) { const r = await rq.get(u).catch(() => null); if (!r || r.status() !== 200) say(`picture ${r?.status()} ${short(u)}`); else { const kb = Math.round((await r.body()).length / 1024); if (kb > 90) heavy.push(`${kb} KB ${short(u)}`); } }
say(`pictures ${images.size}; heavier than 90 KB on a phone: ${heavy.join(' ; ') || 'none'}`);

// ── how fast a tap answers, on a processor four times slower ──
if (PART === 0) {
  say('\n== taps on a slow phone (4x)');
  const slow = async (page, c) => { const s = await c.newCDPSession(page); await s.send('Emulation.setCPUThrottlingRate', { rate: 4 }); };
  const tap = async (page, what, find, after = 900) => { await page.evaluate(() => { window.__ev = []; }); const el = await find(page); if (!(await el.count())) return say(`  ${what}: not found`); await el.first().scrollIntoViewIfNeeded().catch(() => {}); await page.waitForTimeout(300); await page.evaluate(() => { window.__ev = []; }); await el.first().tap({ timeout: 5000 }).catch((e) => say(`  ${what}: ${String(e).slice(0, 80)}`)); await page.waitForTimeout(after); const v = await page.evaluate(() => (window.__ev || []).sort((a, b) => b[1] - a[1])[0]); say(`  ${what}: ${v ? `${v[1]} ms (waited ${v[2]}, worked ${v[3]})` : 'under 16 ms'}`); };
  const by = (role, name) => (p) => p.getByRole(role, { name });
  for (const [path, taps] of [
    ['/', [['menu', by('button', /open menu/i)], ['close menu', by('button', /close/i)], ['search', by('button', /search products/i)]]],
    ['/shop', [['first add to cart', by('button', /to cart$/i)], ['sort or filter', by('button', /filter|sort/i)]]],
    ['/product/step-first-walker-moon-light', [['colour', by('button', /pink & white/i)], ['more', by('button', /increase/i)], ['next photo', by('button', /next/i)], ['add to cart', by('button', /^add to cart$/i)], ['buy now', by('button', /^buy now$/i), 3500]]],
  ]) {
    const { c, page } = await open(412, slow); say(path);
    try { await page.goto(B + path, { waitUntil: 'load' }); await settle(page); await page.waitForTimeout(2500);
      const loaf = await page.evaluate(() => { const by = {}; for (const [u, d, f] of window.__loaf) { const k = u.replace(location.origin, '').replace(/\?.*/, '').slice(0, 60) || '?'; by[k] = by[k] || [0, 0, 0]; by[k][0] += d; by[k][1] += f; by[k][2]++; } return Object.entries(by).sort((a, b) => b[1][0] - a[1][0]).slice(0, 8).map(([k, v]) => `${v[0]} ms ${k} (${v[2]}x, layout ${v[1]})`); });
      say(`  busy while loading: ${loaf.join(' ; ')}`);
      for (const [what, find, after] of taps) await tap(page, what, find, after);
      if (/product/.test(path)) { say(`  now at ${short(page.url())}`); await page.screenshot({ path: `${OUT}/checkout-412.png` });
        for (const [what, find] of [['delivery option', (p) => p.locator('section[aria-labelledby="co-shipping-title"] label').nth(2)], ['payment option', (p) => p.locator('input[type=radio][name*=pay i]').last()]]) await tap(page, what, find); }
    } catch (e) { say(`  ${String(e).slice(0, 160)}`); }
    await c.close();
  }
}
writeFileSync(`${OUT}/pages-${PART}.json`, JSON.stringify(result, null, 1)); await browser.close(); say('\ndone');
