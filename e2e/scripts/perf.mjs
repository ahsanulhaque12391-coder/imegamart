/**
 * Lab performance measurement for one build (same method before and after).
 * Mobile viewport 390x844, CPU 4x slowdown, network ~"Fast 4G" (9 Mbps / 150 ms RTT),
 * cold cache. Reports the median of N runs per route.
 *
 *   node e2e/scripts/perf.mjs --base http://127.0.0.1:4181 --out perf.json [--runs 3]
 *
 * These are local lab numbers against a mock API, not field data and not a
 * Lighthouse score. Google Fonts are fetched from the real CDN in both runs.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://127.0.0.1:4180').replace(/\/$/, '');
const outFile = arg('out', 'perf.json');
const runs = Number(arg('runs', 3));
const routes = [['home', '/'], ['product', '/product/premium-wireless-earbuds'], ['shop', '/shop']];

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

async function once(browser, route) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await context.addInitScript(() => {
    try { localStorage.setItem('imegamart_cookie_consent', 'declined'); } catch { /* ignore */ }
    window.__lcp = 0; window.__cls = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (1.5 * 1024 * 1024) / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  const bytes = { total: 0, js: 0, css: 0, img: 0, font: 0 };
  let requests = 0;
  const types = new Map();
  cdp.on('Network.responseReceived', (e) => types.set(e.requestId, e.type));
  cdp.on('Network.loadingFinished', (e) => {
    requests++;
    bytes.total += e.encodedDataLength;
    const t = types.get(e.requestId);
    if (t === 'Script') bytes.js += e.encodedDataLength;
    else if (t === 'Stylesheet') bytes.css += e.encodedDataLength;
    else if (t === 'Image') bytes.img += e.encodedDataLength;
    else if (t === 'Font') bytes.font += e.encodedDataLength;
  });

  const t0 = Date.now();
  await page.goto(base + route, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1500);
  const vitals = await page.evaluate(() => ({ lcp: window.__lcp, cls: window.__cls, dcl: performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd || 0 }));
  const result = { lcpMs: Math.round(vitals.lcp), cls: Number(vitals.cls.toFixed(4)), domContentLoadedMs: Math.round(vitals.dcl), wallMs: Date.now() - t0, requests, kb: Object.fromEntries(Object.entries(bytes).map(([k, v]) => [k, Math.round(v / 1024)])) };
  await context.close();
  return result;
}

const browser = await chromium.launch({ channel: 'chrome' });
const report = {};
for (const [name, route] of routes) {
  const samples = [];
  for (let i = 0; i < runs; i++) samples.push(await once(browser, route));
  report[name] = {
    lcpMs: median(samples.map((s) => s.lcpMs)),
    cls: median(samples.map((s) => s.cls)),
    domContentLoadedMs: median(samples.map((s) => s.domContentLoadedMs)),
    requests: median(samples.map((s) => s.requests)),
    kb: { total: median(samples.map((s) => s.kb.total)), js: median(samples.map((s) => s.kb.js)), css: median(samples.map((s) => s.kb.css)), img: median(samples.map((s) => s.kb.img)), font: median(samples.map((s) => s.kb.font)) },
    samples,
  };
}
await browser.close();
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));
console.log(JSON.stringify(Object.fromEntries(Object.entries(report).map(([k, v]) => [k, { ...v, samples: undefined }])), null, 2));
