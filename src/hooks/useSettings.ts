import { useQuery } from '@tanstack/react-query';
import { getHeroSlides, getPromoBanners, getTrustBarItems, getDeliveryCharges, getContactInfo, getFlashSaleConfig, getCoupons, getReviews } from '@/services/api';
import { getPaymentGatewayConfig } from '@/services/paymentConfig';

export function useHeroSlides() {
  return useQuery({ queryKey: ['heroSlides'], queryFn: getHeroSlides, staleTime: 5 * 60_000 });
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

export type PaymentMethodId = 'cod' | 'bkash' | 'nagad';
const ALL_METHODS: PaymentMethodId[] = ['cod', 'bkash', 'nagad'];

/** Public gateway switches from admin → Settings → Payment (courier/payment.php?public=1). */
export function usePaymentGateways() {
  return useQuery({ queryKey: ['paymentGateways'], queryFn: getPaymentGatewayConfig, staleTime: 5 * 60_000 });
}

/**
 * Methods a customer may choose. A gateway an admin has explicitly switched off
 * is hidden; gateways with no saved row keep the previous behaviour (offered).
 */
export function availablePaymentMethods(config?: Record<string, { enabled?: boolean }> | null): PaymentMethodId[] {
  if (!config) return ALL_METHODS;
  return ALL_METHODS.filter((id) => config[id]?.enabled !== false);
}
