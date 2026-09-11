import { getSettings } from "@/services/api";
import type { HeroSlide } from "@/types";
import { type SectionFilterType } from "@/lib/siteSettings";

export const defaultHeroSlides: HeroSlide[] = [
  { id: '1', title: '', subtitle: '', ctaText: 'Shop Now', ctaLink: '/shop', image: '', isActive: true },
];
export const defaultTrustItems = [
  { icon: 'Truck', text: 'সারাদেশে ডেলিভারি' },
  { icon: 'Shield', text: '100% অরিজিনাল' },
  { icon: 'Clock', text: '24/7 সাপোর্ট' },
];
export const defaultContact = { phone: '', email: '', address: '', whatsapp: '', facebook: '', instagram: '' };
export const defaultDelivery = { insideDhaka: 80, outsideDhaka: 150, freeDeliveryMinAmount: undefined as number | undefined };
export const defaultFlash = { title: '', endDate: '', isActive: false };

export const ICON_SUGGESTIONS = ['Truck', 'Shield', 'Clock', 'Star', 'Heart', 'Award', 'Gift', 'Zap', 'Package', 'ShieldCheck', 'BadgeCheck', 'Headphones', 'CreditCard', 'RefreshCw', 'ThumbsUp', 'CheckCircle', 'Lock', 'Banknote'];

export const FILTER_OPTIONS: { value: SectionFilterType; label: string }[] = [
  { value: 'featured', label: 'ফিচার্ড' },
  { value: 'trending', label: 'ট্রেন্ডিং' },
  { value: 'bestSeller', label: 'বেস্ট সেলার' },
  { value: 'newArrival', label: 'নতুন পণ্য' },
  { value: 'flashSale', label: 'ফ্ল্যাশ সেল' },
  { value: 'all', label: 'সকল পণ্য' },
];

export async function loadSettings() {
  try { return await getSettings(); } catch { return {}; }
}
