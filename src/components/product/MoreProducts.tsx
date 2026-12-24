import { useMemo } from 'react';
import ProductRow from '@/components/home/ProductRow';
import ProductCard from '@/components/product/ProductCard';
import { useProducts } from '@/hooks/useProducts';
import { useI18n } from '@/lib/i18n';
import { useProductList } from '@/lib/productLists';
import type { Product } from '@/types';

function Row({ id, title, products, listId, listName }: { id: string; title: string; products: Product[]; listId: string; listName: string }) {
  if (products.length === 0) return null;
  return (
    <section className="mt-12" aria-labelledby={id}>
      <h2 id={id} className="mb-4 text-xl font-bold md:text-2xl">{title}</h2>
      <ProductRow label={title}>
        {products.map((p, i) => <ProductCard key={p.id} product={p} listId={listId} listName={listName} index={i} />)}
      </ProductRow>
    </section>
  );
}

/** Others of the same category. */
export function RelatedProducts({ product }: { product: Product }) {
  const { data: all } = useProducts();
  const { t } = useI18n();
  const related = useMemo(
    () => (product.categorySlug ? (all ?? []).filter((p) => p.id !== product.id && p.categorySlug === product.categorySlug && (!p.category || !product.category || p.category === product.category)).slice(0, 8) : []),
    [product, all],
  );
  return <Row id="pdp-related" title={t('product.related')} products={related} listId="related_products" listName="Related Products" />;
}

/** Products this browser has opened before. */
export function RecentProducts({ productId }: { productId: string }) {
  const { data: all } = useProducts();
  const ids = useProductList('recent');
  const { t } = useI18n();
  const recent = useMemo(
    () => ids.filter((id) => id !== productId).map((id) => all?.find((p) => p.id === id)).filter((p): p is Product => Boolean(p)).slice(0, 8),
    [ids, productId, all],
  );
  return <Row id="pdp-recent" title={t('product.recentlyViewed')} products={recent} listId="recently_viewed" listName="Recently viewed" />;
}
