/**
 * Lab performance measurement for one build (same method before and after).
 * Mobile viewport 390x844, CPU 4x slowdown, network ~"Fast 4G" (9 Mbps / 150 ms RTT),
 * cold cache. Reports the median of N runs per route, plus a checkout interaction.
 *
 *   node e2e/scripts/perf.mjs --base http://localhost:8090 --out perf.json [--runs 3]
 *
 * These are local lab numbers, not field data and not a Lighthouse score:
 * - lcpMs / cls come from PerformanceObserver in the page;
 * - longTaskMs is the sum of (long task - 50 ms) until load + 1.5 s — a TBT-like
 *   lab signal, not Lighthouse TBT;
 * - the checkout interaction reports the slowest Event Timing entry (a lab proxy
 *   for INP — field INP needs real users) and Buy Now → dialog time.
 * Local hosting latency does not predict cPanel latency. Google Fonts come from
 * the real CDN in every run.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://127.0.0.1:4180').replace(/\/$/, '');
const outFile = arg('out', 'perf.json');
const runs = Number(arg('runs', 3));
const productPath = '/product/premium-wireless-earbuds';
const routes = [['home', '/'], ['product', productPath], ['shop', '/shop']];

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

async function throttledPage(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'bn-BD' });
  await context.addInitScript(() => {
    try { localStorage.setItem('imegamart_cookie_consent', 'declined'); } catch { /* ignore */ }
    window.__lcp = 0; window.__cls = 0; window.__long = 0; window.__events = [];
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long += Math.max(0, e.duration - 50); }).observe({ type: 'longtask', buffered: true });
    try {
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__events.push({ name: e.name, duration: e.duration }); })
        .observe({ type: 'event', buffered: true, durationThreshold: 16 });
    } catch { /* Event Timing unsupported */ }
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (1.5 * 1024 * 1024) / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  const bytes = { total: 0, js: 0, css: 0, img: 0, font: 0 };
  const counter = { requests: 0 };
  const types = new Map();
  cdp.on('Network.responseReceived', (e) => types.set(e.requestId, e.type));
  cdp.on('Network.loadingFinished', (e) => {
    counter.requests++;
    bytes.total += e.encodedDataLength;
    const t = types.get(e.requestId);
    if (t === 'Script') bytes.js += e.encodedDataLength;
    else if (t === 'Stylesheet') bytes.css += e.encodedDataLength;
    else if (t === 'Image') bytes.img += e.encodedDataLength;
    else if (t === 'Font') bytes.font += e.encodedDataLength;
  });
  const kb = () => Object.fromEntries(Object.entries(bytes).map(([k, v]) => [k, Math.round(v / 1024)]));
  return { context, page, counter, kb };
}

async function once(browser, route) {
  const { context, page, counter, kb } = await throttledPage(browser);
  const t0 = Date.now();
  await page.goto(base + route, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1500);
  const vitals = await page.evaluate(() => ({ lcp: window.__lcp, cls: window.__cls, long: window.__long, dcl: performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd || 0 }));
  const result = { lcpMs: Math.round(vitals.lcp), cls: Number(vitals.cls.toFixed(4)), longTaskMs: Math.round(vitals.long), domContentLoadedMs: Math.round(vitals.dcl), wallMs: Date.now() - t0, requests: counter.requests, kb: kb() };
  await context.close();
  return result;
}

/** Product page → Buy Now → type name → pick a payment method (the real Quick Checkout). */
async function checkout(browser) {
  const { context, page } = await throttledPage(browser);
  await page.goto(base + productPath, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1000);
  await page.evaluate(() => { window.__events = []; window.__long = 0; });
  const t0 = Date.now();
  await page.getByRole('button', { name: 'এখনই কিনুন', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'দ্রুত অর্ডার' });
  await dialog.getByRole('heading', { name: 'দ্রুত অর্ডার' }).waitFor();
  const openMs = Date.now() - t0;
  await dialog.getByLabel('পূর্ণ নাম', { exact: true }).click();
  await page.keyboard.type('Rahim', { delay: 60 });
  await dialog.locator('input[type=radio]:not([disabled])').last().click();
  await page.waitForTimeout(800);
  const r = await page.evaluate(() => ({ maxEvent: Math.max(0, ...window.__events.map((e) => e.duration)), events: window.__events.length, long: window.__long }));
  await context.close();
  return { openDialogMs: openMs, maxEventMs: Math.round(r.maxEvent), eventEntries: r.events, longTaskMs: Math.round(r.long) };
}

const browser = await chromium.launch({ channel: 'chrome' });
const report = { method: { viewport: '390x844 @2x', cpu: '4x', network: '9 Mbps / 150 ms RTT', cache: 'cold', runs, base } };
for (const [name, route] of routes) {
  const samples = [];
  for (let i = 0; i < runs; i++) samples.push(await once(browser, route));
  report[name] = {
    lcpMs: median(samples.map((s) => s.lcpMs)),
    cls: median(samples.map((s) => s.cls)),
    longTaskMs: median(samples.map((s) => s.longTaskMs)),
    domContentLoadedMs: median(samples.map((s) => s.domContentLoadedMs)),
    requests: median(samples.map((s) => s.requests)),
    kb: { total: median(samples.map((s) => s.kb.total)), js: median(samples.map((s) => s.kb.js)), css: median(samples.map((s) => s.kb.css)), img: median(samples.map((s) => s.kb.img)), font: median(samples.map((s) => s.kb.font)) },
    samples,
  };
}
const cs = [];
for (let i = 0; i < runs; i++) cs.push(await checkout(browser));
report.checkout = {
  openDialogMs: median(cs.map((s) => s.openDialogMs)),
  maxEventMs: median(cs.map((s) => s.maxEventMs)),
  longTaskMs: median(cs.map((s) => s.longTaskMs)),
  samples: cs,
};
await browser.close();
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));
console.log(JSON.stringify(Object.fromEntries(Object.entries(report).map(([k, v]) => [k, { ...v, samples: undefined }])), null, 2));
