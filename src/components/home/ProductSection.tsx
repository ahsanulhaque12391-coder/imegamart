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

  // view_item_list only when the section actually enters the viewport, once:
  // firing on mount counted below-fold sections nobody saw.
  const sectionEl = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = sectionEl.current;
    if (!el || products.length === 0 || tracked.current) return;
    if (!('IntersectionObserver' in window)) {
      trackViewItemList(listId, title, products.slice(0, 12));
      tracked.current = true;
      return;
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && !tracked.current) {
        tracked.current = true;
        trackViewItemList(listId, title, products.slice(0, 12));
        io.disconnect();
      }
    }, { rootMargin: '100px' });
    io.observe(el);
    return () => io.disconnect();
  }, [products, listId, title]);

  const limited = maxProducts ? products.slice(0, maxProducts) : products;
  if (limited.length === 0) return null;

  const resolvedInitial = initialCount ?? Math.min(colsDesktop, 5) * 2;
  let style: PaginationStyle = globalStyle;
  if (paginationMode === 'loadmore') style = 'loadmore';
  else if (paginationMode === 'numbered') style = 'numbered';

  return (
    <section ref={(el) => { sectionEl.current = el; if (typeof ref === "function") ref(el); else if (ref) (ref as { current: HTMLElement | null }).current = el; }} className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8" aria-labelledby={headingId}>
      <SectionHeader
        id={headingId}
        title={heading}
        action={viewAllLink && !hideShowAll ? { href: viewAllLink, label: t('common.viewAll') } : undefined}
        controls={undefined}
      />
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
    </section>
  );
});

export default ProductSection;
