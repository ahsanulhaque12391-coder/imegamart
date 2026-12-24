// Google's own speed test (the one behind PageSpeed Insights) on every public page. The browser carries the shop's
// own mark, so no ad or analytics platform counts these visits; Google's container still loads as it does for customers.
import lighthouse, { desktopConfig } from 'lighthouse';
import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';
const B = (process.env.BASE || 'https://immbd.com').replace(/\/$/, ''); const OUT = process.argv[2];
const PART = Number(process.env.PART || 0), PARTS = Number(process.env.PARTS || 1), RUNS = Number(process.env.RUNS || 1);
if (process.env.INSECURE) process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; const TAG = process.env.TAG || 'live';
const map = process.env.PAGES_ONLY ? '' : await fetch(`${B}/sitemap.xml`).then((r) => r.text());
const all = process.env.PAGES_ONLY ? process.env.PAGES_ONLY.split(' ') : [...new Set([...[...map.matchAll(/<loc>([^<]+)/g)].map((m) => m[1].replace(/&amp;/g, '&').replace(/^https?:\/\/[^/]+/, '')), ...(process.env.PAGES || '').split(' ').filter(Boolean), '/cart', '/checkout', '/login', '/wishlist'])];
const mine = all.filter((_, i) => i % PARTS === PART); const rows = []; let slow = 0;
async function run(path, form) {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', ...(process.env.INSECURE ? ['--ignore-certificate-errors'] : [])] });
  try {
    await browser.setCookie({ name: '_imm_staff', value: '1', domain: new URL(B).hostname, path: '/', secure: B.startsWith('https'), sameSite: 'Lax' });
    const page = await browser.newPage();
    const settings = { disableStorageReset: true, output: 'json', blockedUrlPatterns: ['*product-presence*', '*/api/track/*', '*/g/collect*', '*google-analytics.com*', '*analytics.google.com*', '*doubleclick*', '*facebook*', '*tiktok*', '*clarity*'] };
    const cfg = form === 'desktop' ? { ...desktopConfig, settings: { ...desktopConfig.settings, ...settings } } : { extends: 'lighthouse:default', settings: { ...settings, ...(slow ? { throttling: { rttMs: 150, throughputKbps: 1638.4, requestLatencyMs: 562.5, downloadThroughputKbps: 1474.56, uploadThroughputKbps: 675, cpuSlowdownMultiplier: slow } } : {}) } };
    const { lhr } = await lighthouse(B + path, undefined, cfg, page); return lhr;
  } finally { await browser.close(); }
}
const num = (l, id) => l.audits[id]?.numericValue ?? NaN; const pc = (l, id) => Math.round((l.categories[id]?.score ?? 0) * 100);
// PageSpeed slows its machine down to about this power; do the same here, whatever this machine is.
const first = await run(mine[0], 'mobile'); const power = first.environment.benchmarkIndex; slow = Math.max(1.2, +(power / 629).toFixed(1)); console.log(`Lighthouse ${first.lighthouseVersion}; this machine ${power}, slowed ${slow}x`);
for (const path of mine) for (const form of ['mobile', 'desktop']) {
  const got = []; for (let i = 0; i < (form === 'mobile' ? RUNS : 1); i++) { try { let l = await run(path, form); for (let again = 0; again < 2 && !l.audits['first-contentful-paint']?.numericValue; again++) { console.log(`${path} ${form}: empty, ${l.runtimeError?.code || ''} ${l.audits['first-contentful-paint']?.errorMessage || ''} ${l.audits['largest-contentful-paint']?.errorMessage || ''}`.slice(0, 300)); l = await run(path, form); } got.push(l); } catch (e) { console.log(`${path} ${form}: ${String(e).slice(0, 120)}`); } }
  if (!got.length) continue; got.sort((a, b) => a.categories.performance.score - b.categories.performance.score); const l = got[got.length >> 1];
  const r = { path, form, perf: pc(l, 'performance'), a11y: pc(l, 'accessibility'), best: pc(l, 'best-practices'), seo: pc(l, 'seo'), fcp: Math.round(num(l, 'first-contentful-paint')), lcp: Math.round(num(l, 'largest-contentful-paint')), tbt: Math.round(num(l, 'total-blocking-time')), cls: +num(l, 'cumulative-layout-shift').toFixed(3), si: Math.round(num(l, 'speed-index')), kb: Math.round(num(l, 'total-byte-weight') / 1024) };
  rows.push(r); console.log(`${form.padEnd(7)} ${String(r.perf).padStart(3)} ${String(r.a11y).padStart(3)} ${String(r.best).padStart(3)} ${String(r.seo).padStart(3)} | FCP ${r.fcp} LCP ${r.lcp} TBT ${r.tbt} CLS ${r.cls} SI ${r.si} | ${r.kb} KB | ${path}`);
  if (form === 'mobile') {
    const el = l.audits['lcp-breakdown-insight']?.details?.items?.find?.((x) => x.type === 'node'); if (el) console.log(`        largest: ${(el.nodeLabel || '').replace(/\s+/g, ' ').slice(0, 70)} ${(el.snippet || '').slice(0, 60)}`);
    const t = l.audits['long-tasks']?.details?.items || []; if (t.length) console.log(`        busy: ${t.filter((x) => x.url).slice(0, 5).map((x) => `${Math.round(x.duration)} ms ${x.url.replace(B, '').replace(/\?.*/, '').slice(0, 34)}`).join(' ; ')}`);
    const f = Object.values(l.audits).filter((a) => a.score !== null && a.score < 0.9 && !['metricSavings'].includes(a.scoreDisplayMode)).map((a) => a.id).filter((x) => !/first-contentful|largest-contentful|total-blocking|speed-index|interactive|cumulative|max-potential/.test(x)); console.log(`        to improve: ${f.join(' ')}`);
  }
}
writeFileSync(`${OUT}/lh-${TAG}-${PART}.json`, JSON.stringify(rows, null, 1));
