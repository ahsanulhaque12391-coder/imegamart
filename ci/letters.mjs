// Which font Chrome takes for `system-ui`, and whether the app's copy of a text page ever counts as a larger paint than its first HTML.
import { chromium } from 'playwright'; const B = 'https://127.0.0.1:8443';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-certificate-errors'] });
const own = async (o) => { const c = await b.newContext({ ignoreHTTPSErrors: true, ...o }); await c.addCookies([{ name: '_imm_staff', value: '1', url: B }]); return c; };
{ const c = await own({}); const p = await c.newPage(); console.log(await p.evaluate(() => { const x = document.createElement('canvas').getContext('2d'); const m = (f) => { x.font = `100px ${f}`; return +x.measureText('Baby walkers, bouncers and kids toys: order online.').width.toFixed(1); }; return ['system-ui', 'sans-serif', "'Liberation Sans'", "'DejaVu Sans'", "'Noto Sans'", 'Roboto', "'Open Sans'"].map((f) => `${f} ${m(f)}`).join('; '); })); await c.close(); }
for (const path of ['/privacy-policy', '/terms', '/shipping-policy', '/return-policy', '/refund-policy', '/about', '/faq', '/contact', '/login', '/track-order', '/cart', '/checkout', '/wishlist']) for (const w of [360, 412, 1350]) {
  const c = await own({ viewport: { width: w, height: w < 700 ? 823 : 940 }, deviceScaleFactor: w < 700 ? 1.75 : 1, isMobile: w < 700, hasTouch: w < 700 }); const p = await c.newPage();
  await p.addInitScript(() => { window.__l = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__l.push([Math.round(e.startTime), e.size, (e.element?.textContent || e.url || '').trim().slice(0, 26)]))).observe({ type: 'largest-contentful-paint', buffered: true }); });
  await p.goto(B + path, { waitUntil: 'load' }); await p.waitForTimeout(1500); const l = await p.evaluate(() => window.__l); const late = l.filter((x) => x[0] > l[0][0] + 60);
  console.log(`${late.length ? 'LATE' : 'ok  '} ${path} ${w}px ${l.map((x) => `${x[0]}ms ${x[1]} "${x[2]}"`).join(' -> ')}`); await c.close(); }
await b.close();
