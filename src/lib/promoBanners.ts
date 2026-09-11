import type { PromoBanner } from '@/types';

export const defaultPromoBanners: PromoBanner[] = [
  {
    id: 'promo-1',
    image: '/images/promo-banner-1.jpg',
    alt: '৩০% পর্যন্ত ছাড়',
    eyebrow: 'সীমিত সময়',
    title: '৩০% পর্যন্ত ছাড়',
    subtitle: 'বেবি এসেনশিয়ালস এ বিশেষ অফার',
    ctaText: 'Shop Now',
    ctaLink: '/shop',
    isActive: true,
  },
  {
    id: 'promo-2',
    image: '/images/promo-banner-2.jpg',
    alt: 'নিরাপদ ও স্টাইলিশ',
    eyebrow: 'প্রিমিয়াম কোয়ালিটি',
    title: 'নিরাপদ ও স্টাইলিশ',
    subtitle: 'আপনার শিশুর জন্য সেরা পণ্য',
    ctaText: 'Shop Now',
    ctaLink: '/shop',
    isActive: true,
  },
];

/**
 * Storefront view: only banners an admin has actually saved and switched on.
 * (The defaults above are editing templates for the admin panel and advertise
 * offers that may not exist, so they are never shown to customers.)
 */
export function parseConfiguredPromoBanners(value: unknown): PromoBanner[] {
  let parsed: unknown = value;
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value); } catch { return []; }
  }
  if (!Array.isArray(parsed)) return [];
  return (parsed as PromoBanner[]).filter((b) => b && b.isActive && typeof b.image === 'string' && b.image.trim());
}

export function mergePromoBanners(value: unknown): PromoBanner[] {
  if (!value) return defaultPromoBanners.map(b => ({ ...b }));
  
  // If it's a string, parse it
  const parsed = typeof value === 'string' ? JSON.parse(value) : value;
  
  if (!Array.isArray(parsed)) return defaultPromoBanners.map(b => ({ ...b }));
  
  // If array has items, use them directly (full CRUD — user controls the list)
  if (parsed.length > 0) return parsed;
  
  return defaultPromoBanners.map(b => ({ ...b }));
}
