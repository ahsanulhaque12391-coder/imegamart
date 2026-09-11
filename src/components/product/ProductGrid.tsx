import { useState, useCallback, useRef, useEffect, useMemo, forwardRef } from 'react';
import { Loader2, ChevronRight, ChevronLeft, Package, MoreHorizontal } from 'lucide-react';
import ProductCard from '@/components/product/ProductCard';
import type { Product } from '@/types';
import { useI18n } from '@/lib/i18n';

/**
 * Pagination style variants:
 * - 'arrow'       → Floating circular arrow button (default)
 * - 'numbered'    → Classic numbered pagination (< 1 2 [3] 4 5 >)
 * - 'rounded'     → Rounded pill-style numbered pagination
 * - 'minimal'     → Simple "Page X of Y" with prev/next
 * - 'dots'        → Dot indicators with prev/next arrows
 * - 'loadmore'    → Simple "Load More" text button (infinite scroll style)
 */
export type PaginationStyle = 'arrow' | 'numbered' | 'rounded' | 'minimal' | 'dots' | 'loadmore';

interface ProductGridProps {
  products: Product[];
  pageSize?: number;
  /** Initial visible count for cumulative modes (loadmore/arrow). Defaults to pageSize. */
  initialCount?: number;
  /** Increment per "Load More" click for cumulative modes. Defaults to pageSize. */
  loadMoreCount?: number;
  listId?: string;
  listName?: string;
  compact?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  gridClassName?: string;
  /** Choose pagination style */
  paginationStyle?: PaginationStyle;
  /** Hide all pagination UI (single static grid). */
  disablePagination?: boolean;
}

/** Tailwind JIT requires literal classnames. Static maps below ensure all variants ship. */
const MOBILE_COLS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
};
const TABLET_COLS: Record<number, string> = {
  2: 'md:grid-cols-2',
  3: 'md:grid-cols-3',
  4: 'md:grid-cols-4',
};
const DESKTOP_COLS: Record<number, string> = {
  3: 'lg:grid-cols-3',
  4: 'lg:grid-cols-4',
  5: 'lg:grid-cols-5',
  6: 'lg:grid-cols-6',
};

export function buildGridClass(mobile = 2, tablet = 3, desktop = 4): string {
  const m = MOBILE_COLS[mobile] || 'grid-cols-2';
  const t = TABLET_COLS[tablet] || 'md:grid-cols-3';
  const d = DESKTOP_COLS[desktop] || 'lg:grid-cols-4';
  return `grid ${m} ${t} ${d} gap-3 sm:gap-4 md:gap-6 lg:gap-7`;
}

function ProductGridImpl({
  products,
  pageSize = 12,
  initialCount,
  loadMoreCount,
  listId = 'product_grid',
  listName = 'Product Grid',
  compact,
  emptyTitle,
  emptyDescription,
  emptyAction,
  gridClassName,
  paginationStyle = 'numbered',
  disablePagination = false,
}: ProductGridProps, ref: React.Ref<HTMLDivElement>) {
  const startCount = initialCount ?? pageSize;
  const stepCount = loadMoreCount ?? pageSize;

  const [currentPage, setCurrentPage] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  // For 'arrow' and 'loadmore' styles, we use cumulative loading
  const [visibleCount, setVisibleCount] = useState(startCount);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const { t } = useI18n();

  const isPageBased = paginationStyle !== 'arrow' && paginationStyle !== 'loadmore';
  const totalPages = Math.ceil(products.length / pageSize);

  const visibleProducts = useMemo(() => {
    if (isPageBased) {
      const start = (currentPage - 1) * pageSize;
      return products.slice(start, start + pageSize);
    }
    return products.slice(0, visibleCount);
  }, [products, currentPage, pageSize, visibleCount, isPageBased]);

  const hasMore = isPageBased ? currentPage < totalPages : visibleCount < products.length;

  // Reset on product list change
  useEffect(() => {
    setCurrentPage(1);
    setVisibleCount(startCount);
  }, [products.length, startCount]);

  const goToPage = useCallback((page: number) => {
    setIsLoading(true);
    setTimeout(() => {
      setCurrentPage(page);
      setIsLoading(false);
      gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 300);
  }, []);

  const handleLoadMore = useCallback(() => {
    setIsLoading(true);
    setTimeout(() => {
      setVisibleCount(prev => Math.min(prev + stepCount, products.length));
      setIsLoading(false);
    }, 400);
  }, [stepCount, products.length]);

  // Generate page numbers with ellipsis
  const pageNumbers = useMemo(() => {
    if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
    const pages: (number | 'ellipsis')[] = [];
    if (currentPage <= 3) {
      pages.push(1, 2, 3, 4, 'ellipsis', totalPages);
    } else if (currentPage >= totalPages - 2) {
      pages.push(1, 'ellipsis', totalPages - 3, totalPages - 2, totalPages - 1, totalPages);
    } else {
      pages.push(1, 'ellipsis', currentPage - 1, currentPage, currentPage + 1, 'ellipsis', totalPages);
    }
    return pages;
  }, [currentPage, totalPages]);

  if (products.length === 0) {
    return (
      <div className="text-center py-20 md:py-24">
        <div className="w-20 h-20 rounded-full bg-secondary/30 flex items-center justify-center mx-auto mb-5">
          <Package className="w-8 h-8 text-muted-foreground/30" />
        </div>
        <p className="text-lg font-heading font-bold mb-2">{emptyTitle || 'কোনো পণ্য পাওয়া যায়নি'}</p>
        {emptyDescription && (
          <p className="text-sm text-muted-foreground/60 mb-6">{emptyDescription}</p>
        )}
        {emptyAction}
      </div>
    );
  }

  const showPagination = products.length > pageSize;

  // ─── Pagination Renderers ───

  const renderNumbered = () => (
    <div className="flex items-center justify-center gap-1 mt-8">
      <button
        onClick={() => goToPage(currentPage - 1)}
        disabled={currentPage === 1 || isLoading}
        className="w-9 h-9 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        aria-label="Previous page"
      >
        <ChevronLeft className="w-4 h-4" />
      </button>
      {pageNumbers.map((p, i) =>
        p === 'ellipsis' ? (
          <span key={`e${i}`} className="w-9 h-9 flex items-center justify-center text-muted-foreground">
            <MoreHorizontal className="w-4 h-4" />
          </span>
        ) : (
          <button
            key={p}
            onClick={() => goToPage(p)}
            disabled={isLoading}
            className={`w-9 h-9 flex items-center justify-center rounded-md text-sm font-medium transition-all duration-200 ${
              p === currentPage
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
            }`}
          >
            {p}
          </button>
        )
      )}
      <button
        onClick={() => goToPage(currentPage + 1)}
        disabled={currentPage === totalPages || isLoading}
        className="w-9 h-9 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        aria-label="Next page"
      >
        <ChevronRight className="w-4 h-4" />
      </button>
    </div>
  );

  const renderRounded = () => (
    <div className="flex items-center justify-center gap-2 mt-8">
      <button
        onClick={() => goToPage(currentPage - 1)}
        disabled={currentPage === 1 || isLoading}
        className="px-3 h-9 flex items-center gap-1 rounded-full text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-secondary border border-border/40 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
      >
        <ChevronLeft className="w-3.5 h-3.5" /> Prev
      </button>
      {pageNumbers.map((p, i) =>
        p === 'ellipsis' ? (
          <span key={`e${i}`} className="w-8 h-8 flex items-center justify-center text-muted-foreground text-xs">···</span>
        ) : (
          <button
            key={p}
            onClick={() => goToPage(p)}
            disabled={isLoading}
            className={`w-9 h-9 flex items-center justify-center rounded-full text-xs font-semibold transition-all duration-200 ${
              p === currentPage
                ? 'bg-primary text-primary-foreground shadow-md scale-110'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground border border-border/20'
            }`}
          >
            {p}
          </button>
        )
      )}
      <button
        onClick={() => goToPage(currentPage + 1)}
        disabled={currentPage === totalPages || isLoading}
        className="px-3 h-9 flex items-center gap-1 rounded-full text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-secondary border border-border/40 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
      >
        Next <ChevronRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  const renderMinimal = () => (
    <div className="flex items-center justify-center gap-4 mt-8">
      <button
        onClick={() => goToPage(currentPage - 1)}
        disabled={currentPage === 1 || isLoading}
        className="w-10 h-10 flex items-center justify-center rounded-full border border-border/40 text-muted-foreground hover:text-foreground hover:border-primary/40 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
      >
        <ChevronLeft className="w-4 h-4" />
      </button>
      <span className="text-sm text-muted-foreground font-medium">
        <span className="text-foreground font-bold">{currentPage}</span> / {totalPages}
      </span>
      <button
        onClick={() => goToPage(currentPage + 1)}
        disabled={currentPage === totalPages || isLoading}
        className="w-10 h-10 flex items-center justify-center rounded-full border border-border/40 text-muted-foreground hover:text-foreground hover:border-primary/40 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
      >
        <ChevronRight className="w-4 h-4" />
      </button>
    </div>
  );

  const renderDots = () => (
    <div className="flex items-center justify-center gap-3 mt-8">
      <button
        onClick={() => goToPage(currentPage - 1)}
        disabled={currentPage === 1 || isLoading}
        className="w-9 h-9 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary disabled:opacity-30 disabled:cursor-not-allowed transition-all"
      >
        <ChevronLeft className="w-4 h-4" />
      </button>
      <div className="flex items-center gap-2">
        {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => {
          const page = totalPages <= 7 ? i + 1 :
            currentPage <= 4 ? i + 1 :
            currentPage >= totalPages - 3 ? totalPages - 6 + i :
            currentPage - 3 + i;
          return (
            <button
              key={page}
              onClick={() => goToPage(page)}
              disabled={isLoading}
              className={`rounded-full transition-all duration-300 ${
                page === currentPage
                  ? 'w-8 h-3 bg-primary'
                  : 'w-3 h-3 bg-muted-foreground/20 hover:bg-muted-foreground/40'
              }`}
              aria-label={`Page ${page}`}
            />
          );
        })}
      </div>
      <button
        onClick={() => goToPage(currentPage + 1)}
        disabled={currentPage === totalPages || isLoading}
        className="w-9 h-9 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary disabled:opacity-30 disabled:cursor-not-allowed transition-all"
      >
        <ChevronRight className="w-4 h-4" />
      </button>
    </div>
  );

  const renderLoadMore = () =>
    hasMore ? (
      <div className="flex justify-center mt-10 md:mt-14">
        <button
          onClick={handleLoadMore}
          disabled={isLoading}
          className="btn-loadmore group/lm px-8 py-3 rounded-full text-sm font-semibold inline-flex items-center gap-2.5 disabled:opacity-60 disabled:cursor-wait"
          aria-label="আরো পণ্য লোড করুন"
        >
          {isLoading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>লোড হচ্ছে…</span>
            </>
          ) : (
            <>
              <span>আরো দেখুন</span>
              <span className="inline-flex items-center justify-center min-w-[28px] h-6 px-2 rounded-full bg-foreground/8 group-hover/lm:bg-primary-foreground/20 text-[11px] font-bold transition-colors duration-300">
                +{Math.min(stepCount, products.length - visibleCount)}
              </span>
              <ChevronRight className="w-4 h-4 transition-transform duration-300 group-hover/lm:translate-x-0.5" />
            </>
          )}
        </button>
      </div>
    ) : null;

  const renderArrow = () =>
    hasMore ? (
      <div ref={loadMoreRef} className="flex justify-center mt-4 md:mt-0 md:absolute md:-right-5 lg:-right-6 md:bottom-1/3 md:z-10">
        <button
          onClick={handleLoadMore}
          disabled={isLoading}
          className="group w-10 h-10 md:w-11 md:h-11 rounded-full bg-card shadow-[0_2px_12px_-2px_hsl(0_0%_0%/0.18)] flex items-center justify-center hover:shadow-[0_4px_18px_-2px_hsl(0_0%_0%/0.25)] active:scale-95 transition-all duration-300 disabled:opacity-40 border border-border/10"
          aria-label="আরো পণ্য লোড করুন"
        >
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin text-primary" />
          ) : (
            <ChevronRight className="w-5 h-5 text-muted-foreground group-hover:text-foreground group-hover:translate-x-0.5 transition-all duration-300" />
          )}
        </button>
      </div>
    ) : null;

  const renderPagination = () => {
    if (!showPagination || disablePagination) return null;
    switch (paginationStyle) {
      case 'numbered': return renderNumbered();
      case 'rounded': return renderRounded();
      case 'minimal': return renderMinimal();
      case 'dots': return renderDots();
      case 'loadmore': return renderLoadMore();
      case 'arrow': return renderArrow();
      default: return renderNumbered();
    }
  };

  // Skeleton placeholders for the "load more" pending state — shimmer style
  const renderSkeletons = () => {
    if (!isLoading || isPageBased) return null;
    const remaining = Math.min(stepCount, products.length - visibleCount);
    if (remaining <= 0) return null;
    return Array.from({ length: remaining }).map((_, i) => (
      <div key={`sk-${i}`} className="flex flex-col gap-3">
        <div className="aspect-[4/5] rounded-3xl skeleton-shimmer" />
        <div className="h-3 w-3/4 rounded-full skeleton-shimmer" />
        <div className="h-3 w-1/2 rounded-full skeleton-shimmer" />
        <div className="h-9 w-full rounded-full skeleton-shimmer mt-1" />
      </div>
    ));
  };

  // Merge external ref with internal gridRef
  const setRefs = (node: HTMLDivElement | null) => {
    (gridRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) (ref as React.MutableRefObject<HTMLDivElement | null>).current = node;
  };

  return (
    <div ref={setRefs}>
      <div className="relative">
        <div className={gridClassName || 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4 md:gap-6 lg:gap-7'}>
          {visibleProducts.map((product, idx) => (
            <div
              key={product.id}
              className="product-reveal"
              style={{ animationDelay: `${(idx % Math.max(stepCount, 1)) * 60}ms` }}
            >
              <ProductCard
                product={product}
                compact={compact}
                listId={listId}
                listName={listName}
                index={idx}
              />
            </div>
          ))}
          {renderSkeletons()}
        </div>

        {/* Arrow style renders inside relative container */}
        {paginationStyle === 'arrow' && !disablePagination && renderArrow()}
      </div>

      {/* Other pagination styles render below grid */}
      {paginationStyle !== 'arrow' && renderPagination()}

      {/* All loaded indicator */}
      {!hasMore && !disablePagination && products.length > pageSize && (
        <p className="text-center text-[11px] uppercase tracking-[0.18em] text-muted-foreground/50 mt-10 md:mt-14">
          <span className="inline-block w-8 h-px bg-border align-middle mr-3" />
          সব পণ্য দেখানো হয়েছে · {products.length} টি
          <span className="inline-block w-8 h-px bg-border align-middle ml-3" />
        </p>
      )}
    </div>
  );
}

const ProductGrid = forwardRef<HTMLDivElement, ProductGridProps>(ProductGridImpl);
ProductGrid.displayName = 'ProductGrid';
export default ProductGrid;
