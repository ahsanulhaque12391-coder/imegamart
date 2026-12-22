import { chromium } from 'playwright';
import fs from 'node:fs';
const out = '/home/hatch/workspace/immbd-dev/preview';
fs.mkdirSync(out, { recursive: true });
const BASE = 'http://127.0.0.1:4188';
const ADMIN = '/admin-preview';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1193/chrome-linux/chrome', args: ['--no-sandbox'] });
async function makePage(viewport, loggedIn = true) {
  const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600, deviceScaleFactor: viewport.width < 600 ? 2 : 1 });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 300)));
  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    const body = route.request().postData() || '';
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.includes('admin-entry')) return json({ match: true, base: ADMIN });
    if (url.includes('admin/mfa.php')) {
      if (body.includes('begin_enroll')) return json({ success: true, data: { secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', otpauth: 'otpauth://totp/I%20Mega%20Mart:owner%40immbd.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=I%20Mega%20Mart&digits=6&period=30' } });
      if (body.includes('confirm_enroll')) return json({ success: true, data: { enrolled: true, recoveryCodes: ['A1B2C-3D4E5','F6G7H-8J9K0','L1M2N-3P4Q5','R6S7T-8U9V0','W1X2Y-3Z4A5','B6C7D-8E9F0','G1H2J-3K4L5','M6N7P-8Q9R0'] } });
      return json({ success: true, data: { enrolled: false, status: 'none', locked: false, recoveryRemaining: 0 } });
    }
    if (url.includes('auth.php')) {
      if (body.includes('mfaCode')) return json({ success: true, user: { id: 1, email: 'owner@immbd.com', name: 'Owner', role: 'admin' }, expiresAt: Date.now() + 18000000 });
      if (body.includes('"login"')) return json({ success: false, mfaRequired: true, error: 'Enter the 6-digit code from your authenticator app.' }, 401);
      return json({ valid: true, expiresAt: Date.now() + 18000000 });
    }
    if (url.includes('settings.php')) return json({ success: true, data: {}, site_branding: null });
    if (url.includes('products') || url.includes('categories') || url.includes('orders')) return json({ success: true, data: [], orders: [] });
    return json({ success: true, data: {} });
  });
  if (loggedIn) await page.addInitScript(() => {
    localStorage.setItem('imegamart_admin', JSON.stringify({ id: 1, email: 'owner@immbd.com', name: 'Owner', role: 'admin', expiresAt: Date.now() + 18000000 }));
  });
  return { ctx, page };
}
async function shot(name, viewport, path, actions, loggedIn = true) {
  const { ctx, page } = await makePage(viewport, loggedIn);
  await page.goto(BASE + path, { waitUntil: 'networkidle' }).catch(() => {});
  await page.waitForTimeout(1000);
  if (actions) await actions(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(name, 'overflowX=', overflow, 'url=', page.url());
  await ctx.close();
}
const D = { width: 1440, height: 900 }, M = { width: 390, height: 844 };
await shot('29-2fa-5h-login-mobile', M, ADMIN + '/login', async (page) => {
  await page.getByLabel('Email').fill('owner@immbd.com');
  await page.getByLabel('Password', { exact: true }).fill('demo-password1');
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForTimeout(800);
  await page.getByLabel('Authenticator code').fill('123456');
}, false);
await shot('29-2fa-5h-security-mobile', M, ADMIN + '/settings?tab=security', async (page) => {
  await page.getByRole('button', { name: /2FA চালু করো/ }).click();
  await page.waitForTimeout(600);
});
await shot('29-2fa-5h-security-desktop', D, ADMIN + '/settings?tab=security', async (page) => {
  await page.getByRole('button', { name: /2FA চালু করো/ }).click();
  await page.waitForTimeout(600);
});
await browser.close();
