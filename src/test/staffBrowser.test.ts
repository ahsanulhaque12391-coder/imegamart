import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isCountedForTesting, isStaffBrowser, leaveBrowserOut, shopDomain } from '@/lib/staffBrowser';
import { sendServerSideEvent } from '@/lib/serverTracking';

const page = readFileSync('index.html', 'utf8')
  .replace(/%VITE_GTM_ID%/g, 'GTM-T6WG27D3').replace(/%VITE_META_PIXEL_ID%/g, '1686401559576057').replace(/%VITE_GA4_ID%/g, 'G-8FT8N01G1W')
  .replace(/%VITE_GTM_PATH%/g, '/tags/');
/** The page's three tag scripts (switches + GTM, Meta, TikTok), run as on the live address. */
const head = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).filter((code) => /__immLive|TiktokAnalyticsObject/.test(code));

function openPage(cookie: string, already: Record<string, unknown> = {}) {
  const jar = [cookie]; const loaded: { src: string; onerror?: () => void }[] = [];
  const document = {
    get cookie() { return jar.filter(Boolean).join('; '); },
    set cookie(v: string) { jar.push(v.split(';')[0]); },
    readyState: 'complete', currentScript: {}, createElement: () => ({}),
    head: { appendChild: (el: { src: string }) => loaded.push(el) },
  };
  // The visitor touches the page at once, so whatever is going to load does.
  const window: Record<string, unknown> = { crypto: globalThis.crypto, addEventListener: (_: string, run: () => void) => run(), ...already };
  const location = { hostname: 'immbd.com', protocol: 'https:', search: '' };
  for (const code of head) new Function('window', 'document', 'location', `with (window) { ${code} }`)(window, document, location);
  return { loaded, fbq: window.fbq as { queue?: IArguments[] }, googleOff: window['ga-disable-G-8FT8N01G1W'] };
}
const inSeconds = (s: number) => Math.floor(Date.now() / 1000) + s;

describe("the shop's own browser", () => {
  it('starts Google and Meta for a customer, with the PageView waiting', () => {
    const { loaded, fbq, googleOff } = openPage('_imm_uid=abc.123456');
    expect(loaded.map((el) => el.src)).toEqual(['/tags/', 'https://connect.facebook.net/en_US/fbevents.js']);
    loaded[0].onerror!(); // the path on this site does not answer: straight from Google then
    expect(loaded[2].src).toBe('https://www.googletagmanager.com/gtm.js?id=GTM-T6WG27D3');
    expect(fbq.queue?.map((call) => [call[0], call[1]])).toEqual([['init', '1686401559576057'], ['track', 'PageView']]);
    expect(googleOff).toBeUndefined();
  });

  it.each([['1', 'marked by an admin sign-in'], [String(inSeconds(-60)), 'counted for a while, and the time is up']])(
    'starts nothing with _imm_staff=%s (%s)', (value) => {
      const { loaded, fbq, googleOff } = openPage(`_imm_uid=abc.123456; _imm_staff=${value}`);
      expect(loaded).toEqual([]);
      // The container Cloudflare adds on its own finds these two.
      expect(googleOff).toBe(true);
      expect(typeof fbq).toBe('function');
      expect(fbq.queue).toBeUndefined();
    });

  it('does not start the container again where Cloudflare has put it into the page', () => {
    expect(openPage('', { google_tags_first_party: ['GTM-T6WG27D3'] }).loaded.map((el) => el.src)).toEqual(['https://connect.facebook.net/en_US/fbevents.js']);
  });

  it('counts it like a customer while an admin tests the tags', () => {
    const { loaded, googleOff } = openPage(`_imm_staff=${inSeconds(3600)}`);
    expect(loaded).toHaveLength(2);
    expect(googleOff).toBeUndefined();
  });
});

describe('the switch in Admin → Tracking', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
  afterEach(() => { document.cookie = '_imm_staff=; max-age=0; path=/'; vi.useRealTimers(); });

  it('leaves the browser out, counts it for a day, then leaves it out again', () => {
    const state = () => [isStaffBrowser(), isCountedForTesting()];
    expect(state()).toEqual([false, false]); // nobody signed in here
    leaveBrowserOut(true);
    expect(state()).toEqual([true, false]);
    leaveBrowserOut(false);
    expect(state()).toEqual([false, true]);
    vi.setSystemTime(Date.now() + 23 * 3600e3);
    expect(state()).toEqual([false, true]);
    vi.setSystemTime(Date.now() + 2 * 3600e3);
    expect(state()).toEqual([true, false]);
  });

  it('is for every address of the shop, wherever the admin signs in', () => {
    expect(['immbd.com', 'www.immbd.com', 'admin.immbd.com', 'localhost', '127.0.0.1'].map(shopDomain))
      .toEqual(['; domain=.immbd.com', '; domain=.immbd.com', '; domain=.immbd.com', '', '']);
  });

  it('sends no server copy either', async () => {
    localStorage.setItem('imegamart_tracking', JSON.stringify({ fbPixelId: '1686401559576057', tiktokPixelId: 'DB9IQ8RC77UB3AQV2VHG' }));
    const fetch = vi.fn((_url: string) => Promise.resolve(new Response('{}')));
    vi.stubGlobal('fetch', fetch);
    leaveBrowserOut(true);
    sendServerSideEvent('PageView', 'evt-staff-0001');
    leaveBrowserOut(false);
    sendServerSideEvent('PageView', 'evt-staff-0002');
    await vi.waitFor(() => expect(fetch.mock.calls.filter(([url]) => url.includes('/api/track/'))).toHaveLength(2));
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(expect.arrayContaining(['/api/track/facebook.php', '/api/track/tiktok.php']));
  });
});
