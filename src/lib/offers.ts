import type { Product } from '@/types';
import type { FlashSaleConfig } from '@/services/api';

/** Time left until an admin-configured end date, or null if missing, invalid or past. */
export function timeRemaining(endDate: string) {
  const end = new Date(endDate).getTime();
  if (!Number.isFinite(end)) return null;
  const diff = end - Date.now();
  if (diff <= 0) return null;
  return {
    days: Math.floor(diff / 86_400_000),
    hours: Math.floor((diff % 86_400_000) / 3_600_000),
    minutes: Math.floor((diff % 3_600_000) / 60_000),
    seconds: Math.floor((diff % 60_000) / 1000),
  };
}

/** True only for a parseable end date that is still in the future. */
export function isLiveEndDate(endDate?: string | null): boolean {
  return Boolean(endDate && timeRemaining(endDate));
}

/** A product is part of the running offer only while its own end date (if any) is in the future. */
export function liveFlashProducts(products: Product[]): Product[] {
  return products.filter((p) => p.isFlashSale && (!p.flashSaleEndDate || isLiveEndDate(p.flashSaleEndDate)));
}

/** True only when an admin switched the offer on AND set an end date that has not passed. */
export function isFlashSaleLive(config: FlashSaleConfig | null | undefined): config is FlashSaleConfig {
  return Boolean(config?.isActive && isLiveEndDate(config.endDate));
}

/**
 * Hot Offer page list. While the flash sale runs it is the flash products;
 * after it ends the page must not go blank (the header Hot Offer button
 * still points here), so fall back to every discounted product, then to
 * flash-ticked products whose own end date has not passed.
 */
export function hotOfferProducts(products: Product[], flashLive: boolean): Product[] {
  if (flashLive) {
    const live = liveFlashProducts(products);
    if (live.length) return live;
  }
  const discounted = products.filter((p) => (p.originalPrice ?? 0) > p.price);
  if (discounted.length) return discounted;
  return liveFlashProducts(products);
}
