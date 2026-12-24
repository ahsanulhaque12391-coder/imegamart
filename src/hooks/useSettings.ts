import { queryOptions, useQuery } from '@tanstack/react-query';
import { getHeroSlides, getHeroSideBanner, getPromoBanners, getTrustBarItems, getDeliveryCharges, getContactInfo, getFlashSaleConfig, getCoupons, getReviews } from '@/services/api';
import { getPaymentGatewayConfig } from '@/services/paymentConfig';
import { paymentOptions, type GatewayConfig, type PaymentMethodId } from '@/lib/paymentMethods';
import type { PaymentSettings } from '@/lib/siteSettings';

const FIVE_MINUTES = 5 * 60_000;
// The queries by themselves: App.tsx asks for them before the first page is drawn.
export const heroSlidesQuery = queryOptions({ queryKey: ['heroSlides'], queryFn: getHeroSlides, staleTime: FIVE_MINUTES });
export const trustBarQuery = queryOptions({ queryKey: ['trustBar'], queryFn: getTrustBarItems, staleTime: FIVE_MINUTES });
export const deliveryChargesQuery = queryOptions({ queryKey: ['deliveryCharges'], queryFn: getDeliveryCharges, staleTime: FIVE_MINUTES });
export const contactInfoQuery = queryOptions({ queryKey: ['contactInfo'], queryFn: getContactInfo, staleTime: FIVE_MINUTES });
export const flashSaleQuery = queryOptions({ queryKey: ['flashSale'], queryFn: getFlashSaleConfig, staleTime: 60_000 });
export const reviewsQuery = queryOptions({ queryKey: ['reviews'], queryFn: getReviews, staleTime: FIVE_MINUTES });
export const paymentGatewaysQuery = queryOptions({ queryKey: ['paymentGateways'], queryFn: getPaymentGatewayConfig, staleTime: FIVE_MINUTES });

export function useHeroSlides() {
  return useQuery(heroSlidesQuery);
}

export function useHeroSideBanner() {
  return useQuery({ queryKey: ['heroSideBanner'], queryFn: getHeroSideBanner, staleTime: FIVE_MINUTES });
}

export function usePromoBanners() {
  return useQuery({ queryKey: ['promoBanners'], queryFn: getPromoBanners, staleTime: FIVE_MINUTES });
}

export function useTrustBar() {
  return useQuery(trustBarQuery);
}

/** `data` is undefined while loading or when settings are unavailable — treat delivery as unknown then. */
export function useDeliveryCharges() {
  return useQuery(deliveryChargesQuery);
}

/** `data` is null when contact details were never configured. */
export function useContactInfo() {
  return useQuery(contactInfoQuery);
}

export function useFlashSaleConfig() {
  return useQuery(flashSaleQuery);
}

export function useCoupons() {
  return useQuery({ queryKey: ['coupons'], queryFn: getCoupons, staleTime: 60_000 });
}

export function useReviews() {
  return useQuery(reviewsQuery);
}

export type { PaymentMethodId } from '@/lib/paymentMethods';

/** Public gateway switches from admin → Settings → Payment (courier/payment.php?public=1). */
export function usePaymentGateways() {
  return useQuery(paymentGatewaysQuery);
}

/**
 * Methods a customer can actually use right now (see paymentOptions for the
 * rule). Checkouts show the unavailable ones too, marked as such; places that
 * only list what the shop accepts (footer, FAQ, product page) use this.
 */
export function availablePaymentMethods(config?: GatewayConfig, payment?: PaymentSettings | null): PaymentMethodId[] {
  return paymentOptions(config, payment).filter((o) => o.available).map((o) => o.id);
}
