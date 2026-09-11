import type { Product } from '@/types';

/** Products with sizes/colours must be configured on the product page before purchase. */
export function hasRequiredOptions(product: Product): boolean {
  return Boolean(product.variants?.some((v) => v.size || v.color));
}
