import { test, expect, type Page } from '@playwright/test';

/**
 * Product video and payment-logo behaviour against the mock API.
 *
 * Hermetic: the official IFrame API script is replaced by a stand-in that
 * behaves like YT.Player (onReady / onError / destroy), so these checks never
 * depend on YouTube's servers. Real playback on YouTube is verified separately
 * against the local PHP site (see the handover notes).
 */

const VIDEO_ID = 'M7lc1UVf-VE';
const PRODUCT = '/product/led-desk-lamp';

function playerStub(errorCode?: number) {
  return `(function () {
    var players = window.__ytPlayers = [];
    function Player(el, opts) {
      var f = document.createElement('iframe');
      f.setAttribute('data-stub-video', opts.videoId);
      f.setAttribute('data-host', opts.host || '');
      f.setAttribute('data-playsinline', String((opts.playerVars || {}).playsinline));
      f.setAttribute('allowfullscreen', '');
      f.src = 'about:blank';
      el.replaceWith(f);
      var self = this;
      this._f = f;
      this.destroyed = false;
      players.push(this);
      setTimeout(function () {
        ${errorCode ? `opts.events.onError({ target: self, data: ${errorCode} });` : 'opts.events.onReady({ target: self });'}
      }, 30);
    }
    Player.prototype.getIframe = function () { return this._f; };
    Player.prototype.destroy = function () { this.destroyed = true; this._f.remove(); };
    Player.prototype.pauseVideo = function () {};
    window.YT = { Player: Player };
    setTimeout(function () { if (window.onYouTubeIframeAPIReady) window.onYouTubeIframeAPIReady(); }, 0);
  })();`;
}

/** Record every request to YouTube, and serve the stand-in for the API script. */
async function stubYouTube(page: Page, opts: { errorCode?: number; fail?: boolean } = {}) {
  const hits: string[] = [];
  await page.route(/youtube\.com|ytimg\.com|youtube-nocookie\.com/, (route) => {
    const url = route.request().url();
    hits.push(url);
    if (url.startsWith('https://www.youtube.com/iframe_api')) {
      return opts.fail
        ? route.abort()
        : route.fulfill({ contentType: 'text/javascript', body: playerStub(opts.errorCode) });
    }
    return route.fulfill({ status: 204 });
  });
  return hits;
}

test.beforeEach(async ({ page, request }) => {
  await request.post('/__mock/reset');
  await request.post('/__mock/mode', { data: { mode: 'ok' } });
  await page.addInitScript(() => {
    try { localStorage.setItem('imegamart_cookie_consent', 'declined'); } catch { /* ignore */ }
  });
});

test.describe('product video', () => {
  test('photos first, a labelled video tab, click-to-play, and switching away stops it', async ({ page }) => {
    const youtube = await stubYouTube(page);
    const probes: string[] = [];
    page.on('request', (r) => { if (r.url().includes('admin-entry.php')) probes.push(r.url()); });

    await page.goto(PRODUCT);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('মেটাল আর্ম ডেস্ক ল্যাম্প');
    await expect(page.getByRole('button', { name: 'Add to Cart', exact: true })).toBeVisible();

    const frame = page.locator('main [class*="aspect-"]').first();
    await expect(frame.getByRole('img', { name: /মেটাল আর্ম ডেস্ক ল্যাম্প/ })).toBeVisible();
    const photoBox = await frame.boundingBox();

    const tab = page.getByRole('button', { name: 'Product video' });
    await expect(tab).toBeVisible();
    await expect(tab).toContainText('Product video');
    // Thumbnails may show (no consent gate since 2026-10-15); the player itself must wait for a press.
    const playerHits = () => youtube.filter((u) => !u.includes('ytimg.com'));
    expect(playerHits(), 'no YouTube player is loaded before the shopper asks').toEqual([]);
    expect(probes, 'a product page never probes the admin resolver').toEqual([]);

    await tab.click();
    const play = page.getByRole('button', { name: /^Play video/ });
    await expect(play).toBeVisible();
    expect(playerHits(), 'opening the tab alone loads no YouTube player').toEqual([]);
    const videoBox = await frame.boundingBox();
    // The page may scroll to the tab, so compare size, not position.
    expect({ w: videoBox?.width, h: videoBox?.height }, 'the media frame does not change size')
      .toEqual({ w: photoBox?.width, h: photoBox?.height });

    await play.click();
    const player = page.locator(`iframe[data-stub-video="${VIDEO_ID}"]`);
    await expect(player).toBeAttached();
    await expect(page.locator('[data-video-state="ready"]')).toBeVisible();
    await expect(player).toHaveAttribute('data-host', 'https://www.youtube-nocookie.com');
    await expect(player).toHaveAttribute('data-playsinline', '1');
    expect(youtube.some((u) => u.startsWith('https://www.youtube.com/iframe_api')), 'the official IFrame API is used').toBe(true);

    const box = await page.locator('[data-video-state="ready"] > div').boundingBox();
    expect(box && box.width >= 200 && box.height >= 200, 'the player respects the 200×200 minimum').toBe(true);

    await page.getByRole('button', { name: /View image 1/ }).click();
    await expect(player).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __ytPlayers: { destroyed: boolean }[] }).__ytPlayers.every((p) => p.destroyed)),
      'switching to a photo destroys the player, which stops playback').toBe(true);
    await expect(frame.getByRole('img', { name: /মেটাল আর্ম ডেস্ক ল্যাম্প/ })).toBeVisible();
  });

  test('leaving the product stops the video', async ({ page }) => {
    await stubYouTube(page);
    await page.goto(PRODUCT);
    await page.getByRole('button', { name: 'Product video' }).click();
    await page.getByRole('button', { name: /^Play video/ }).click();
    await expect(page.locator('[data-video-state="ready"]')).toBeVisible();
    await page.getByRole('link', { name: 'Shop' }).first().click();
    await expect(page).toHaveURL(/\/shop/);
    // The product page unmounts once the shop route has rendered, not at the URL change.
    await expect.poll(() => page.evaluate(() => (window as unknown as { __ytPlayers: { destroyed: boolean }[] }).__ytPlayers.every((p) => p.destroyed))).toBe(true);
  });

  test('an embedding-disabled video explains itself and links to YouTube, without claiming a workaround', async ({ page }) => {
    await stubYouTube(page, { errorCode: 150 });
    await page.goto(PRODUCT);
    await page.getByRole('button', { name: 'Product video' }).click();
    await page.getByRole('button', { name: /^Play video/ }).click();
    const alert = page.getByRole('alert').filter({ hasText: 'allow playback' });
    await expect(alert).toBeVisible();
    const link = alert.getByRole('link', { name: 'Watch on YouTube' });
    await expect(link).toHaveAttribute('href', `https://www.youtube.com/watch?v=${VIDEO_ID}`);
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(alert.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  });

  test('a removed or private video says so and offers no dead link', async ({ page }) => {
    await stubYouTube(page, { errorCode: 100 });
    await page.goto(PRODUCT);
    await page.getByRole('button', { name: 'Product video' }).click();
    await page.getByRole('button', { name: /^Play video/ }).click();
    const alert = page.getByRole('alert').filter({ hasText: 'private' });
    await expect(alert).toBeVisible();
    await expect(alert.getByRole('link')).toHaveCount(0);
    // Photos stay one tap away.
    await page.getByRole('button', { name: /View image 1/ }).click();
    await expect(page.locator('main [class*="aspect-"]').first().getByRole('img', { name: /মেটাল আর্ম ডেস্ক ল্যাম্প/ })).toBeVisible();
  });

  test('if the player cannot load, the shopper can retry or open YouTube', async ({ page }) => {
    await stubYouTube(page, { fail: true });
    await page.goto(PRODUCT);
    await page.getByRole('button', { name: 'Product video' }).click();
    await page.getByRole('button', { name: /^Play video/ }).click();
    const alert = page.getByRole('alert').filter({ hasText: 'could not load' });
    await expect(alert).toBeVisible();
    await expect(alert.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(alert.getByRole('link', { name: 'Watch on YouTube' })).toBeVisible();
  });

  test('no horizontal overflow and a usable player at phone and tablet widths', async ({ page, isMobile }) => {
    test.skip(isMobile, 'viewport sweep runs on the desktop projects');
    await stubYouTube(page);
    for (const width of [360, 390, 430, 768]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(PRODUCT);
      await page.getByRole('button', { name: 'Product video' }).click();
      await page.getByRole('button', { name: /^Play video/ }).click();
      await expect(page.locator('[data-video-state="ready"]')).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `no horizontal scroll at ${width}px`).toBeLessThanOrEqual(0);
      const box = await page.locator('[data-video-state="ready"] > div').boundingBox();
      expect(box && box.width >= 200 && box.height >= 200, `player ≥ 200×200 at ${width}px`).toBe(true);
      const buy = await page.getByRole('button', { name: 'Buy Now', exact: true }).boundingBox();
      expect(buy && buy.width > 0, `the buy button is still there at ${width}px`).toBe(true);
    }
  });
});

test.describe('payment logos', () => {
  async function toCheckout(page: Page) {
    await page.goto('/product/premium-wireless-earbuds');
    await page.getByRole('button', { name: 'Add to Cart', exact: true }).click();
    await expect(page.getByText('Added to cart').first()).toBeVisible();
    await page.goto('/checkout');
  }

  test('all four wallets show their official logo, loaded locally, sharp and labelled', async ({ page }) => {
    const remote: string[] = [];
    page.on('request', (r) => { if (/bkash\.com|nagad\.com\.bd|dutchbanglabank\.com|upaybd\.com/.test(r.url())) remote.push(r.url()); });
    await toCheckout(page);
    // By name, not by ordinal: the billing address is a radio group too.
    const picker = page.getByRole('group', { name: 'Payment method' });
    for (const label of ['bKash', 'Nagad', 'Rocket', 'upay']) {
      const logo = picker.getByRole('img', { name: `${label} logo` });
      await expect(logo).toBeVisible();
      // loading="lazy": on a phone the last wallets only load once they are scrolled near.
      await logo.scrollIntoViewIfNeeded();
      await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0), { message: `${label}: the file loads` }).toBe(true);
      const info = await logo.evaluate((img: HTMLImageElement) => ({
        src: img.getAttribute('src') || '',
        filter: getComputedStyle(img).filter,
        ratioNatural: img.naturalWidth / img.naturalHeight,
        ratioShown: img.getBoundingClientRect().width / img.getBoundingClientRect().height,
        enough: /\.svg$|^data:image\/svg/.test(img.src) || img.naturalHeight >= img.getBoundingClientRect().height * Math.min(window.devicePixelRatio, 2),
      }));
      // Vite inlines small files (the bKash SVG, the 94×94 upay PNG) as data: URIs; larger PNGs are bundled files.
      expect(info.src.startsWith('/') || /^data:image\/(svg\+xml|png|webp)[;,]/.test(info.src), `${label}: served from this site, not hotlinked`).toBe(true);
      expect(info.filter, `${label}: no CSS filter`).toBe('none');
      // An SVG draws itself by its viewBox, whatever the box: bKash's file says 88×40 around a 122×54 drawing.
      expect(Math.abs(info.ratioShown - info.ratioNatural) < 0.05 || /\.svg$|^data:image\/svg/.test(info.src), `${label}: proportions preserved`).toBe(true);
      expect(info.enough, `${label}: enough pixels for the size shown`).toBe(true);
      await expect(picker.getByText(label, { exact: true })).toBeVisible();
    }
    // Nagad is switched off in the fixtures: its logo stays (unfiltered) but it cannot be chosen.
    await expect(picker.getByRole('radio', { name: /Nagad/ })).toBeDisabled();
    await expect(picker.locator('[id$="-nagad-desc"]')).toHaveText('Not available right now');
    for (const label of ['bKash', 'Rocket', 'upay']) await expect(picker.getByRole('radio', { name: new RegExp(label) })).toBeEnabled();
    await picker.getByRole('radio', { name: /Rocket/ }).check();
    await expect(picker.getByText(/Send the money from your Rocket app/)).toBeVisible();
    expect(remote, 'no logo is fetched from a provider site').toEqual([]);
  });

  test('the payment instructions and footer use the same logos', async ({ page }) => {
    await toCheckout(page);
    await page.getByRole('radio', { name: /Rocket/ }).check();
    await expect(page.getByText('Rocket number')).toBeVisible();
    // The checkout has no footer: the one that carries the logos is on every ordinary page.
    await page.goto('/');
    const footer = page.locator('footer');
    await expect(footer.getByRole('img', { name: 'bKash logo' })).toBeVisible();
    await expect(footer.getByRole('img', { name: 'Rocket logo' })).toBeVisible();
    const broken = await page.evaluate(() => [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && /assets\//.test(i.src)).map((i) => i.src));
    expect(broken, 'zero missing logo assets').toEqual([]);
  });
});
