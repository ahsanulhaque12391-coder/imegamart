import { useQuery } from '@tanstack/react-query';
import { getHeroSlides, getHeroSideBanner, getPromoBanners, getTrustBarItems, getDeliveryCharges, getContactInfo, getFlashSaleConfig, getCoupons, getReviews } from '@/services/api';
import { getPaymentGatewayConfig } from '@/services/paymentConfig';
import { paymentOptions, type GatewayConfig, type PaymentMethodId } from '@/lib/paymentMethods';
import type { PaymentSettings } from '@/lib/siteSettings';

export function useHeroSlides() {
  return useQuery({ queryKey: ['heroSlides'], queryFn: getHeroSlides, staleTime: 5 * 60_000 });
}

export function useHeroSideBanner() {
  return useQuery({ queryKey: ['heroSideBanner'], queryFn: getHeroSideBanner, staleTime: 5 * 60_000 });
}

export function usePromoBanners() {
  return useQuery({ queryKey: ['promoBanners'], queryFn: getPromoBanners, staleTime: 5 * 60_000 });
}

export function useTrustBar() {
  return useQuery({ queryKey: ['trustBar'], queryFn: getTrustBarItems, staleTime: 5 * 60_000 });
}

/** `data` is undefined while loading or when settings are unavailable — treat delivery as unknown then. */
export function useDeliveryCharges() {
  return useQuery({ queryKey: ['deliveryCharges'], queryFn: getDeliveryCharges, staleTime: 5 * 60_000 });
}

/** `data` is null when contact details were never configured. */
export function useContactInfo() {
  return useQuery({ queryKey: ['contactInfo'], queryFn: getContactInfo, staleTime: 5 * 60_000 });
}

export function useFlashSaleConfig() {
  return useQuery({ queryKey: ['flashSale'], queryFn: getFlashSaleConfig, staleTime: 60_000 });
}

export function useCoupons() {
  return useQuery({ queryKey: ['coupons'], queryFn: getCoupons, staleTime: 60_000 });
}

export function useReviews() {
  return useQuery({ queryKey: ['reviews'], queryFn: getReviews, staleTime: 5 * 60_000 });
}

export type { PaymentMethodId } from '@/lib/paymentMethods';

/** Public gateway switches from admin → Settings → Payment (courier/payment.php?public=1). */
export function usePaymentGateways() {
  return useQuery({ queryKey: ['paymentGateways'], queryFn: getPaymentGatewayConfig, staleTime: 5 * 60_000 });
}

/**
 * Methods a customer can actually use right now (see paymentOptions for the
 * rule). Checkouts show the unavailable ones too, marked as such; places that
 * only list what the shop accepts (footer, FAQ, product page) use this.
 */
export function availablePaymentMethods(config?: GatewayConfig, payment?: PaymentSettings | null): PaymentMethodId[] {
  return paymentOptions(config, payment).filter((o) => o.available).map((o) => o.id);
}
