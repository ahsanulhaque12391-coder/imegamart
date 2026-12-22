/**
 * The shop's own contact details. They appear as "customer" details on test
 * orders and in the footer/contact page (where Meta Automatic Advanced
 * Matching can scrape them), and must never be sent or stored as a customer
 * match key — Meta then learns every visitor is the shop itself
 * (duplicate email 96% / duplicate phone 76% diagnostics, 2026-12-22 audit).
 */

/** Normalized (8801…) shop numbers. */
export const SHOP_PHONES = new Set(['8801775242690', '8801318736644']);

/** Known shop mailboxes; any @immbd.com address is the shop, not a customer. */
export const SHOP_EMAILS = [
  'hello@immbd.com',
  'support@immbd.com',
  'order@immbd.com',
  'info@immbd.com',
];

export function normalizeBdPhoneDigits(raw?: string): string {
  if (!raw) return '';
  let digits = raw.replace(/[^0-9]/g, '');
  while (digits.startsWith('88') && digits.length > 11) digits = digits.substring(2);
  if (digits.length === 10 && digits.startsWith('1')) digits = '0' + digits;
  return digits ? '88' + digits : '';
}

export function isShopPhone(raw?: string): boolean {
  const normalized = normalizeBdPhoneDigits(raw);
  return !!normalized && SHOP_PHONES.has(normalized);
}

export function isShopEmail(raw?: string): boolean {
  const email = (raw || '').trim().toLowerCase();
  return email.endsWith('@immbd.com') || SHOP_EMAILS.includes(email);
}

/** A plausible customer email: real shape, not the shop's own mailbox. */
export function customerEmail(raw?: string): string | undefined {
  const email = (raw || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return undefined;
  if (isShopEmail(email)) return undefined;
  return email;
}
