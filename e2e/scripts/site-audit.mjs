/**
 * Live storefront audit: rendering, responsiveness and console health.
 *
 * Read-only. It navigates and inspects; it never submits a form or places an
 * order. Run:  node site-audit.mjs [baseURL]
 */
import { chromium, devices } from '@playwright/test';

const BASE = process.argv[2] || 'https://immbd.com';

const VIEWPORTS = [
  { name: 'phone-390',   width: 390,  height: 664 },
  { name: 'phone-360',   width: 360,  height: 740 },
  { name: 'tablet-768',  width: 768,  height: 1024 },
  { name: 'laptop-1280', width: 1280, height: 800 },
  { name: 'desktop-1440', width: 1440, height: 900 },
];

/** What a visitor can reach without signing in. */
const PAGES = [
  ['home', '/'],
  ['shop', '/shop'],
  ['cart', '/cart'],
  ['checkout', '/checkout'],
  ['track', '/track-order'],
  ['contact', '/contact'],
  ['faq', '/faq'],
  ['login', '/login'],
  ['shipping', '/shipping-policy'],
  ['return', '/return-policy'],
  ['refund', '/refund-policy'],
  ['privacy', '/privacy-policy'],
  ['404', '/this-page-does-not-exist'],
];

/** Runs inside the page. Everything here is measured, not guessed. */
const audit = () => {
  const vw = document.documentElement.clientWidth;
  const out = { overflowX: 0, wideElements: [], brokenImages: [], tinyTapTargets: [], tinyText: [] };

  out.overflowX = Math.max(0, document.documentElement.scrollWidth - vw);

  // Anything sticking out past the right edge by more than a rounding error.
  for (const el of document.querySelectorAll('body *')) {
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || s.position === 'fixed') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.right > vw + 1 || r.left < -1) {
      // An element inside its own horizontal scroller is allowed to be wide.
      let p = el.parentElement, scrollable = false;
      while (p && p !== document.body) {
        const ps = getComputedStyle(p);
        if (ps.overflowX === 'auto' || ps.overflowX === 'scroll') { scrollable = true; break; }
        p = p.parentElement;
      }
      if (!scrollable) {
        out.wideElements.push({
          tag: el.tagName.toLowerCase(),
          cls: (el.className || '').toString().slice(0, 60),
          left: Math.round(r.left), right: Math.round(r.right), vw,
        });
      }
    }
  }
  out.wideElements = out.wideElements.slice(0, 8);

  for (const img of document.images) {
    if (img.complete && img.naturalWidth === 0 && img.currentSrc) {
      out.brokenImages.push(img.currentSrc.slice(0, 120));
    }
  }

  // Interactive things a thumb has to hit.
  for (const el of document.querySelectorAll('a, button, input[type=checkbox], input[type=radio], select')) {
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    // Clipped to 1px and revealed on focus — the skip-to-content link.
    if (s.clip !== 'auto' || s.clipPath !== 'none' || (r.width <= 2 && r.height <= 2)) continue;
    // A radio or checkbox inside a big <label> is tapped by the label.
    const label = el.closest('label');
    if (label && label !== el) {
      const lr = label.getBoundingClientRect();
      if (lr.height >= 40 && lr.width >= 40) continue;
    }
    if (r.height < 24 || r.width < 24) {
      out.tinyTapTargets.push({
        tag: el.tagName.toLowerCase(),
        text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 40),
        w: Math.round(r.width), h: Math.round(r.height),
      });
    }
  }
  out.tinyTapTargets = out.tinyTapTargets.slice(0, 8);

  // Text under 12px is the thing that gets reported as "I can't read it".
  for (const el of document.querySelectorAll('body *')) {
    if (!el.childNodes.length) continue;
    const hasOwnText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 2);
    if (!hasOwnText) continue;
    const size = parseFloat(getComputedStyle(el).fontSize);
    if (size && size < 12) {
      out.tinyText.push({ size, text: el.textContent.trim().slice(0, 40) });
    }
  }
  out.tinyText = out.tinyText.slice(0, 5);

  return out;
};

const browser = await chromium.launch({ channel: 'chrome' });
const findings = [];
let checks = 0;

// One product slug, read from the live catalogue so the audit follows real data.
let productPath = null;
{
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  try {
    const res = await p.request.get(`${BASE}/api/products.php`);
    const json = await res.json();
    const list = Array.isArray(json) ? json : (json.data ?? json.products ?? json.items ?? []);
    const first = list.find((x) => x.slug);
    if (first) productPath = `/product/${first.slug}`;
  } catch { /* catalogue unreachable; the home page check will say so */ }
  await ctx.close();
}
if (productPath) PAGES.splice(2, 0, ['product', productPath]);

for (const vp of VIEWPORTS) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.width < 500 ? 3 : 1,
    isMobile: vp.width < 500,
    hasTouch: vp.width < 500,
    userAgent: vp.width < 500 ? devices['Pixel 7'].userAgent : undefined,
    locale: 'bn-BD',
  });

  for (const [label, path] of PAGES) {
    const page = await context.newPage();
    const consoleErrors = [];
    const failedRequests = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 160)); });
    page.on('requestfailed', (r) => {
      // An abort is this script navigating away mid-flight, not a site fault.
      const why = r.failure()?.errorText || '';
      if (/ERR_ABORTED|NS_BINDING_ABORTED/i.test(why)) return;
      failedRequests.push(`${r.method()} ${r.url().slice(0, 100)} (${why})`);
    });
    page.on('response', (r) => { if (r.status() >= 500) failedRequests.push(`${r.status()} ${r.url().slice(0, 100)}`); });

    let status = 0;
    try {
      // The cart and checkout need a line, or they bounce. Seed one from the
      // live catalogue so those two pages are audited as a shopper sees them.
      if (label === 'cart' || label === 'checkout') {
        await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.evaluate(async (base) => {
          const r = await fetch(base + '/api/products.php').then((x) => x.json());
          const list = Array.isArray(r) ? r : (r.data ?? r.products ?? r.items ?? []);
          const prod = list.find((x) => Number(x.stock) > 0 && !(x.variants || []).length) || list[0];
          if (prod) localStorage.setItem('imegamart_cart', JSON.stringify([{ product: prod, quantity: 1 }]));
          localStorage.setItem('imegamart_cookie_consent', 'declined');
        }, BASE);
      }
      // domcontentloaded + a settle wait: 'networkidle' never fires on pages
      // that poll (the live-viewer badge), which reported healthy pages as dead.
      const resp = await page.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 45000 });
      status = resp ? resp.status() : 0;
      await page.waitForTimeout(2500);
    } catch (e) {
      findings.push({ vp: vp.name, page: label, kind: 'navigation', detail: String(e).slice(0, 140) });
      await page.close();
      continue;
    }

    const r = await page.evaluate(audit);
    checks++;

    const push = (kind, detail) => findings.push({ vp: vp.name, page: label, kind, detail });
    if (label !== '404' && status >= 400) push('http', `status ${status}`);
    if (r.overflowX > 1) push('sideways-scroll', `${r.overflowX}px past the viewport`);
    for (const w of r.wideElements) push('element-overflows', `<${w.tag} class="${w.cls}"> right=${w.right} vw=${w.vw}`);
    for (const b of r.brokenImages) push('broken-image', b);
    for (const t of r.tinyTapTargets) push('tap-target', `<${t.tag}> "${t.text}" ${t.w}x${t.h}px`);
    for (const t of r.tinyText) push('tiny-text', `${t.size}px "${t.text}"`);
    for (const c of [...new Set(consoleErrors)]) push('console-error', c);
    for (const f of [...new Set(failedRequests)]) push('request-failed', f);

    await page.close();
  }
  await context.close();
}

await browser.close();

console.log(`\n=== ${BASE} — ${checks} page/viewport combinations checked ===\n`);
if (!findings.length) {
  console.log('No rendering, overflow, image, tap-target or console problems found.');
} else {
  const byKind = {};
  for (const f of findings) (byKind[f.kind] ??= []).push(f);
  for (const [kind, list] of Object.entries(byKind).sort((a, b) => b[1].length - a[1].length)) {
    console.log(`\n## ${kind}  (${list.length})`);
    for (const f of list.slice(0, 14)) console.log(`   [${f.vp}] ${f.page}: ${f.detail}`);
    if (list.length > 14) console.log(`   ... and ${list.length - 14} more`);
  }
}
console.log('');
