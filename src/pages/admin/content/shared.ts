import { getSettings } from "@/services/api";
import type { HeroSlide } from "@/types";
import { type SectionFilterType } from "@/lib/siteSettings";

export const defaultHeroSlides: HeroSlide[] = [
  { id: '1', title: '', subtitle: '', ctaText: 'Shop Now', ctaLink: '/shop', image: '', isActive: true },
];
export const defaultTrustItems = [
  { icon: 'Truck', text: 'Nationwide delivery' },
  { icon: 'Shield', text: '100% original' },
  { icon: 'Clock', text: '24/7 support' },
];
export const defaultContact = { phone: '', email: '', address: '', whatsapp: '', facebook: '', instagram: '', tradeLicense: '', dbid: '', bin: '', complaintContact: '' };
export const defaultDelivery = { insideDhaka: 80, outsideDhaka: 150, freeDeliveryMinAmount: undefined as number | undefined };
export const defaultFlash = { title: '', endDate: '', isActive: false };

export const ICON_SUGGESTIONS = ['Truck', 'Shield', 'Clock', 'Star', 'Heart', 'Award', 'Gift', 'Zap', 'Package', 'ShieldCheck', 'BadgeCheck', 'Headphones', 'CreditCard', 'RefreshCw', 'ThumbsUp', 'CheckCircle', 'Lock', 'Banknote'];

export const FILTER_OPTIONS: { value: SectionFilterType; label: string }[] = [
  { value: 'featured', label: 'Featured' },
  { value: 'trending', label: 'Trending' },
  { value: 'bestSeller', label: 'Best sellers' },
  { value: 'newArrival', label: 'New arrivals' },
  { value: 'flashSale', label: 'Flash sale' },
  { value: 'all', label: 'All products' },
];

export async function loadSettings() {
  try { return await getSettings(); } catch { return {}; }
}
