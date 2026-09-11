import { useEffect, useRef, forwardRef } from 'react';
import { useSiteSettings } from '@/lib/siteSettings';
import { Link } from 'react-router-dom';
import ProductCard from '@/components/product/ProductCard';
import ProductGrid, { buildGridClass, type PaginationStyle } from '@/components/product/ProductGrid';
import { ChevronRight } from 'lucide-react';
import type { Product } from '@/types';
import { trackViewItemList } from '@/lib/pixelEvents';

interface ProductSectionProps {
  title: string;
  products: Product[];
  viewAllLink?: string;
  scrollable?: boolean;
  /** Hide the "Show All" link entirely */
  hideShowAll?: boolean;
  /** Total cap on rendered products (admin) */
  maxProducts?: number;
  /** Initial visible count for cumulative pagination (default = colsDesktop) */
  initialCount?: number;
  /** Increment per "Load More" click (default 4) */
  loadMoreCount?: number;
  /** Per-breakpoint columns (mobile/tablet/desktop) */
  colsMobile?: 1 | 2;
  colsTablet?: 2 | 3 | 4;
  colsDesktop?: 3 | 4 | 5 | 6;
  /** Override pagination behaviour for this section */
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
  colsDesktop = 6,
  paginationMode = 'loadmore',
}, _ref) {
  const { paginationStyle: globalStyle } = useSiteSettings();
  const tracked = useRef(false);
  const listId = title.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();

  useEffect(() => {
    if (products.length > 0 && !tracked.current) {
      trackViewItemList(listId, title, products.slice(0, 12));
      tracked.current = true;
    }
  }, [products.length, listId, title]);

  // Apply maxProducts cap
  const limitedProducts = maxProducts ? products.slice(0, maxProducts) : products;

  if (limitedProducts.length === 0) return null;

  // Resolve initial visible count → fallback to one full desktop row
  const resolvedInitial = initialCount ?? colsDesktop;

  // Map section pagination mode → ProductGrid pagination style
  let style: PaginationStyle = globalStyle;
  let disablePagination = false;
  if (paginationMode === 'loadmore') style = 'loadmore';
  else if (paginationMode === 'numbered') style = 'numbered';
  else if (paginationMode === 'none') {
    disablePagination = true;
  }

  const gridClassName = buildGridClass(colsMobile, colsTablet, colsDesktop);

  return (
    <section className="py-12 md:py-20">
      <div className="container">
        {/* Section header — premium Daraz/Amazon style */}
        <div className="flex items-end justify-between gap-4 mb-7 md:mb-10">
          <div className="min-w-0">
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="!mb-0 text-xl md:text-3xl font-heading font-bold tracking-tight leading-none">
                {title}
              </h2>
              <span className="hidden md:inline-flex items-center h-6 px-2.5 rounded-full bg-secondary/60 text-[11px] font-semibold text-muted-foreground/80 tabular-nums">
                {limitedProducts.length}
              </span>
            </div>
            <div className="section-accent-bar w-12 h-[3px] rounded-full mt-3" />
          </div>
          {viewAllLink && !hideShowAll && (
            <Link
              to={viewAllLink}
              className="group/all shrink-0 inline-flex items-center gap-1.5 text-xs md:text-sm font-semibold text-muted-foreground hover:text-primary transition-colors duration-300 whitespace-nowrap"
            >
              <span className="relative">
                সব দেখুন
                <span className="absolute -bottom-0.5 left-0 right-0 h-px bg-primary scale-x-0 group-hover/all:scale-x-100 origin-left transition-transform duration-500" />
              </span>
              <ChevronRight className="w-4 h-4 transition-transform duration-300 group-hover/all:translate-x-1" />
            </Link>
          )}
        </div>

        {scrollable ? (
          <div className="flex gap-4 md:gap-7 overflow-x-auto overflow-y-visible scrollbar-hide pb-3 snap-x snap-mandatory -mx-4 px-4 md:mx-0 md:px-0">
            {limitedProducts.map((p, idx) => (
              <div key={p.id} className="shrink-0 w-[170px] md:w-[260px] snap-start overflow-visible product-reveal" style={{ animationDelay: `${Math.min(idx, 8) * 50}ms` }}>
                <ProductCard product={p} compact listId={listId} listName={title} index={idx} />
              </div>
            ))}
          </div>
        ) : (
          <ProductGrid
            products={limitedProducts}
            pageSize={resolvedInitial}
            initialCount={resolvedInitial}
            loadMoreCount={loadMoreCount}
            listId={listId}
            listName={title}
            paginationStyle={style}
            gridClassName={gridClassName}
            disablePagination={disablePagination}
          />
        )}
      </div>
    </section>
  );
});

export default ProductSection;
