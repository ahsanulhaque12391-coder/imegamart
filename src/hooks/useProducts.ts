import { queryOptions, useQuery } from '@tanstack/react-query';
import { getProducts, getProductBySlug } from '@/services/api';
import type { Product } from '@/types';

// The queries by themselves: App.tsx asks for them before the first page is drawn.
export const productsQuery = (opts?: { category?: string; search?: string }) => queryOptions<Product[]>({
  queryKey: ['products', opts?.category, opts?.search],
  queryFn: ({ signal }) => getProducts(opts, signal),
  staleTime: 60_000,
});

export const productQuery = (slug: string) => queryOptions<Product | null>({
  queryKey: ['product', slug],
  queryFn: ({ signal }) => getProductBySlug(slug, signal),
  staleTime: 60_000,
});

export function useProducts(opts?: { category?: string; search?: string; enabled?: boolean }) {
  return useQuery({ ...productsQuery(opts), enabled: opts?.enabled ?? true });
}

export function useProduct(slug: string) {
  return useQuery({ ...productQuery(slug), enabled: !!slug });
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
