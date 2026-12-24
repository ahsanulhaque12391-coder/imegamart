// Does a page ever freeze? The same steps as shop.mjs at desktop width, many times.
import { chromium } from '@playwright/test';
import { watched } from './guard.mjs';
const B = 'http://127.0.0.1'; const browser = await chromium.launch({ channel: 'chrome' }); let n = 0, stuck = 0; const end = Date.now() + 7 * 60000;
const all = () => { for (const el of document.querySelectorAll('body *')) { getComputedStyle(el).overflowX; el.getBoundingClientRect(); el.scrollWidth; } };
await Promise.all([1, 2, 3].map(async () => {
  while (Date.now() < end && stuck < 4) {
    const c = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const page = await watched(await c.newPage());
    try {
      await page.goto(`${B}/product/table-ball-happy-winner`); await page.getByRole('button', { name: 'Add to Cart', exact: true }).click(); await page.getByText('Added to cart').first().waitFor();
      for (const path of ['/', '/shop', '/collections/kids-games', '/', '/shop', '/product/step-first-walker-moon-light']) {
        await page.goto(B + path); await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        for (let y = 0; y < 5000; y += 700) { await page.evaluate((t) => window.scrollTo(0, t), y); await page.waitForTimeout(40); }
        await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(250); await page.evaluate(all); await page.screenshot({ type: 'jpeg', quality: 60 }); n++;
      }
    } catch (e) { stuck++; console.log(`after ${n} pages: ${e.message.split('\n')[0]}`); }
    await Promise.race([c.close(), new Promise((r) => setTimeout(r, 5000))]);
  }
}));
console.log(`${n} pages opened at 1280px, stuck ${stuck} times`); process.exit(0);
