/**
 * The shop's own browsers: an admin's sign-in leaves the cookie (public/api/utils/staff_browser.php),
 * and nothing from them goes to Meta, TikTok, Google or Clarity. Its value is the unix time until
 * which the browser is counted all the same; index.html reads it before any tag starts.
 */
const countedUntil = () => Number(document.cookie.match(/(?:^|; )_imm_staff=(\d+)/)?.[1] ?? NaN) * 1000;

export const isStaffBrowser = () => countedUntil() <= Date.now();
export const isCountedForTesting = () => countedUntil() > Date.now();

/** The shop's whole domain, as the server sets it: the admin has an address of its own. '' on localhost or an IP address. */
export const shopDomain = (host: string) => (/^(localhost|\d+\.\d+\.\d+\.\d+)$/.test(host) ? '' : `; domain=.${host.split('.').slice(-2).join('.')}`);

/** Leave this browser out, or count it for the next 24 hours to test the tags. From the next page load on. */
export function leaveBrowserOut(out: boolean): void {
  const until = out ? 1 : Math.floor(Date.now() / 1000) + 86400;
  document.cookie = `_imm_staff=${until}; path=/; max-age=31536000; SameSite=Lax${shopDomain(location.hostname)}${location.protocol === 'https:' ? '; Secure' : ''}`;
}
