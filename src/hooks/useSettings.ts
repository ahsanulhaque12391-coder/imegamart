import { useQuery } from '@tanstack/react-query';
import { getHeroSlides, getPromoBanners, getTrustBarItems, getDeliveryCharges, getContactInfo, getFlashSaleConfig, getCoupons, getReviews } from '@/services/api';

export function useHeroSlides() {
  return useQuery({ queryKey: ['heroSlides'], queryFn: getHeroSlides, staleTime: 5 * 60_000 });
}

export function usePromoBanners() {
  return useQuery({ queryKey: ['promoBanners'], queryFn: getPromoBanners, staleTime: 5 * 60_000 });
}

export function useTrustBar() {
  return useQuery({ queryKey: ['trustBar'], queryFn: getTrustBarItems, staleTime: 5 * 60_000 });
}

export function useDeliveryCharges() {
  return useQuery({ queryKey: ['deliveryCharges'], queryFn: getDeliveryCharges, staleTime: 5 * 60_000 });
}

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
