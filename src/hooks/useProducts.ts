import { useQuery } from '@tanstack/react-query';
import { getProducts, getProductBySlug } from '@/services/api';
import type { Product } from '@/types';

export function useProducts(opts?: { category?: string; search?: string; enabled?: boolean }) {
  return useQuery<Product[]>({
    queryKey: ['products', opts?.category, opts?.search],
    queryFn: ({ signal }) => getProducts(opts, signal),
    enabled: opts?.enabled ?? true,
    staleTime: 60_000,
  });
}

export function useProduct(slug: string) {
  return useQuery<Product | null>({
    queryKey: ['product', slug],
    queryFn: ({ signal }) => getProductBySlug(slug, signal),
    enabled: !!slug,
    staleTime: 60_000,
  });
}

export function useFeaturedProducts() {
  const { data: products, ...rest } = useProducts();
  return { ...rest, data: products?.filter(p => p.isFeatured) || [] };
}

export function useTrendingProducts() {
  const { data: products, ...rest } = useProducts();
  return { ...rest, data: products?.filter(p => p.isTrending) || [] };
}

export function useBestSellers() {
  const { data: products, ...rest } = useProducts();
  return { ...rest, data: products?.filter(p => p.isBestSeller) || [] };
}

export function useNewArrivals() {
  const { data: products, ...rest } = useProducts();
  return { ...rest, data: products?.filter(p => p.isNewArrival) || [] };
}

export function useFlashSaleProducts() {
  const { data: products, ...rest } = useProducts();
  return { ...rest, data: products?.filter(p => p.isFlashSale) || [] };
}
