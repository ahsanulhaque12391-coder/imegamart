import { useEffect, useRef, forwardRef } from 'react';
import { useSiteSettings } from '@/lib/siteSettings';
import ProductCard from '@/components/product/ProductCard';
import ProductGrid, { buildGridClass, type PaginationStyle } from '@/components/product/ProductGrid';
import SectionHeader from '@/components/common/SectionHeader';
import ProductRow, { RowArrows, type ProductRowHandle } from '@/components/home/ProductRow';
import type { Product } from '@/types';
import { trackViewItemList } from '@/lib/pixelEvents';
import { useI18n } from '@/lib/i18n';
import { stripEmoji } from '@/lib/format';

interface ProductSectionProps {
  title: string;
  products: Product[];
  viewAllLink?: string;
  scrollable?: boolean;
  hideShowAll?: boolean;
  maxProducts?: number;
  initialCount?: number;
  loadMoreCount?: number;
  colsMobile?: 1 | 2;
  colsTablet?: 2 | 3 | 4;
  colsDesktop?: 3 | 4 | 5 | 6;
  paginationMode?: 'loadmore' | 'numbered' | 'none';
}

const ProductSection = forwardRef<HTMLElement, ProductSectionProps>(function ProductSection({
  title,
  products,
  viewAllLink,
  scrollable,
  hideShowAll,
  maxProducts,
  initialCount,
  loadMoreCount = 4,
  colsMobile = 2,
  colsTablet = 3,
  colsDesktop = 5,
  paginationMode = 'loadmore',
}, ref) {
  const { paginationStyle: globalStyle } = useSiteSettings();
  const { t } = useI18n();
  const tracked = useRef(false);
  const row = useRef<ProductRowHandle>(null);
  // Analytics list id derivation is unchanged so reports stay comparable.
  const listId = title.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
  const heading = stripEmoji(title);
  const headingId = `section-${listId || 'products'}-${products[0]?.id ?? 'x'}`;

  // view_item_list fires once per section mount (the ref guards against re-renders).
  useEffect(() => {
    if (products.length > 0 && !tracked.current) {
      trackViewItemList(listId, title, products.slice(0, 12));
      tracked.current = true;
    }
  }, [products, listId, title]);

  const limited = maxProducts ? products.slice(0, maxProducts) : products;
  if (limited.length === 0) return null;

  const resolvedInitial = initialCount ?? Math.min(colsDesktop, 5) * 2;
  let style: PaginationStyle = globalStyle;
  if (paginationMode === 'loadmore') style = 'loadmore';
  else if (paginationMode === 'numbered') style = 'numbered';

  return (
    <section ref={ref} className="container section" aria-labelledby={headingId}>
      <SectionHeader
        id={headingId}
        title={heading}
        action={viewAllLink && !hideShowAll ? { href: viewAllLink, label: t('common.viewAll') } : undefined}
        controls={scrollable && limited.length > 1 ? <RowArrows onPrev={() => row.current?.scroll(-1)} onNext={() => row.current?.scroll(1)} /> : undefined}
      />
      {scrollable ? (
        <ProductRow ref={row} label={heading}>
          {limited.map((p, idx) => <ProductCard key={p.id} product={p} listId={listId} listName={title} index={idx} />)}
        </ProductRow>
      ) : (
        <ProductGrid
          products={limited}
          pageSize={resolvedInitial}
          initialCount={resolvedInitial}
          loadMoreCount={loadMoreCount}
          listId={listId}
          listName={title}
          paginationStyle={style}
          gridClassName={buildGridClass(colsMobile, colsTablet, colsDesktop)}
          disablePagination={paginationMode === 'none'}
        />
      )}
    </section>
  );
});

export default ProductSection;
