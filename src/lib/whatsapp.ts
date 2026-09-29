import type { ContactInfo } from '@/types';

/**
 * Numbers that shipped as code defaults/placeholders. They are never shown to
 * customers even if they were saved into settings unchanged.
 */
const PLACEHOLDER_NUMBERS = new Set(['8801700000000']);

/** Normalise a Bangladesh mobile number to wa.me form (8801XXXXXXXXX), or null. */
export function normalizeBdWhatsApp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = String(raw).replace(/\D/g, '');
  if (/^01[3-9]\d{8}$/.test(digits)) digits = `88${digits}`;
  if (/^8801[3-9]\d{8}$/.test(digits) && !PLACEHOLDER_NUMBERS.has(digits)) return digits;
  return null;
}

/** Extract the number from a wa.me / api.whatsapp.com URL saved in branding settings. */
export function numberFromWhatsAppUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const fromPath = u.hostname.endsWith('wa.me') ? u.pathname.replace(/\//g, '') : '';
    return normalizeBdWhatsApp(fromPath || u.searchParams.get('phone'));
  } catch {
    return normalizeBdWhatsApp(url);
  }
}

/**
 * One source of truth for every WhatsApp link on the storefront.
 * Priority: the business contact record (admin → Content → Contact, also shown
 * on the contact page), then the branding "WhatsApp URL". Placeholder or
 * malformed numbers resolve to null so no link is rendered at all.
 */
export function resolveWhatsAppNumber(contact: ContactInfo | null | undefined, brandingUrl?: string | null): string | null {
  return normalizeBdWhatsApp(contact?.whatsapp) ?? numberFromWhatsAppUrl(brandingUrl);
}

export function whatsappLink(number: string, message?: string): string {
  return `https://wa.me/${number}${message ? `?text=${encodeURIComponent(message)}` : ''}`;
}

/**
 * The message a shopper sends when they order a specific product on WhatsApp.
 * Only fields the product actually has are included — an empty SKU or variant
 * line reads as a mistake to the shop owner reading it on their phone.
 */
export function productOrderMessage(product: {
  name: string;
  sku?: string;
  price: string;
  variant?: string;
  url: string;
}): string {
  const lines = [
    'আমি এই প্রোডাক্টটি অর্ডার করতে চাই:',
    '',
    `পণ্য: ${product.name}`,
  ];
  if (product.variant) lines.push(`ভ্যারিয়েন্ট: ${product.variant}`);
  if (product.sku) lines.push(`SKU: ${product.sku}`);
  lines.push(`মূল্য: ${product.price}`, `লিংক: ${product.url}`);
  return lines.join('\n');
}

/** +880 1XXX-XXXXXX for display. */
export function formatBdPhoneForDisplay(number: string): string {
  const d = number.replace(/\D/g, '');
  const local = d.startsWith('880') ? d.slice(3) : d.replace(/^0/, '');
  return local.length === 10 ? `+880 ${local.slice(0, 4)}-${local.slice(4)}` : number;
}
