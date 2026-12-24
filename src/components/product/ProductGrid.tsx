import { useState, useRef, useEffect, useMemo, forwardRef } from 'react';
import { ChevronRight, ChevronLeft } from 'lucide-react';
import ProductCard from '@/components/product/ProductCard';
import { CardsInSteps } from '@/components/common/Later';
import StatusNotice from '@/components/common/StatusNotice';
import type { Product } from '@/types';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';

/**
 * Pagination behaviour chosen in admin → Branding. Page-based styles
 * ('numbered' | 'rounded' | 'minimal' | 'dots') share one accessible numbered
 * control; 'loadmore' | 'arrow' append products with a "show more" button.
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
  paginationStyle?: PaginationStyle;
  /** Hide all pagination UI (single static grid). */
  disablePagination?: boolean;
  /** Controlled page (page-based styles) — lets the shop keep the page in the URL. */
  page?: number;
  onPageChange?: (page: number) => void;
  /** The cards' heading level: h2 where nothing stands between the page's h1 and the grid. */
  headingAs?: 'h2' | 'h3';
  /** So many first cards are on the screen when the page opens: their photos do not wait. */
  priorityCount?: number;
}

const MOBILE_COLS: Record<number, string> = { 1: 'grid-cols-1', 2: 'grid-cols-2' };
const TABLET_COLS: Record<number, string> = { 2: 'sm:grid-cols-2 md:grid-cols-2', 3: 'sm:grid-cols-3 md:grid-cols-4', 4: 'sm:grid-cols-3 md:grid-cols-4' };
/**
 * Desktop density is capped by usable card width: at most 4 columns at lg
 * (≥1024px) and 5 at xl; a 6-column setting only applies from 2xl (≥1536px).
 */
const DESKTOP_COLS: Record<number, string> = {
  3: 'lg:grid-cols-3',
  4: 'lg:grid-cols-4',
  5: 'lg:grid-cols-5',
  6: 'lg:grid-cols-5',
};

export function buildGridClass(mobile = 2, tablet = 3, desktop = 4): string {
  const m = MOBILE_COLS[mobile] || 'grid-cols-2';
  const t = TABLET_COLS[tablet] || 'md:grid-cols-3';
  const d = DESKTOP_COLS[desktop] || 'lg:grid-cols-4';
  return `grid ${m} ${t} ${d} gap-3 sm:gap-4 lg:gap-5`;
}

const DEFAULT_GRID = 'grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 lg:gap-5';

function pageList(current: number, total: number): (number | 'gap')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  if (current <= 3) return [1, 2, 3, 4, 'gap', total];
  if (current >= total - 2) return [1, 'gap', total - 3, total - 2, total - 1, total];
  return [1, 'gap', current - 1, current, current + 1, 'gap', total];
}

function ProductGridImpl({
  products,
  pageSize = 12,
  initialCount,
  loadMoreCount,
  listId = 'product_grid',
  listName = 'Product Grid',
  emptyTitle,
  emptyDescription,
  emptyAction,
  gridClassName,
  paginationStyle = 'numbered',
  disablePagination = false,
  page: controlledPage,
  onPageChange,
  headingAs,
  priorityCount = 0,
}: ProductGridProps, ref: React.Ref<HTMLDivElement>) {
  const startCount = initialCount ?? pageSize;
  const stepCount = loadMoreCount ?? pageSize;
  const { t } = useI18n();
  const fmt = useFormat();
  const gridRef = useRef<HTMLDivElement>(null);

  const isPageBased = paginationStyle !== 'arrow' && paginationStyle !== 'loadmore';
  const totalPages = Math.max(1, Math.ceil(products.length / pageSize));
  const [internalPage, setInternalPage] = useState(1);
  const [visibleCount, setVisibleCount] = useState(startCount);
  const currentPage = Math.min(Math.max(1, controlledPage ?? internalPage), totalPages);

  // Reset cumulative/uncontrolled state when the result set changes.
  useEffect(() => {
    if (controlledPage === undefined) setInternalPage(1);
    setVisibleCount(startCount);
  }, [products.length, startCount, controlledPage]);

  const visibleProducts = useMemo(() => {
    if (disablePagination) return products;
    if (isPageBased) return products.slice((currentPage - 1) * pageSize, currentPage * pageSize);
    return products.slice(0, visibleCount);
  }, [products, currentPage, pageSize, visibleCount, isPageBased, disablePagination]);

  const goToPage = (p: number) => {
    const next = Math.min(Math.max(1, p), totalPages);
    if (onPageChange) onPageChange(next); else setInternalPage(next);
    gridRef.current?.scrollIntoView({ block: 'start' });
  };

  if (products.length === 0) {
    return (
      <StatusNotice
        title={emptyTitle || t('shop.noProducts')}
        description={emptyDescription}
        action={emptyAction}
      />
    );
  }

  const setRefs = (node: HTMLDivElement | null) => {
    (gridRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) (ref as React.MutableRefObject<HTMLDivElement | null>).current = node;
  };

  const pagerBtn = 'inline-flex h-11 min-w-11 items-center justify-center rounded-lg border px-3 text-[15px] font-medium tabular-nums transition-colors';
  const showPager = !disablePagination && products.length > pageSize;
  const hasMore = !isPageBased && visibleCount < products.length;

  return (
    <div ref={setRefs} className="scroll-mt-24">
      <div className={gridClassName || DEFAULT_GRID}>
        <CardsInSteps>
          {visibleProducts.map((product, idx) => (
            <ProductCard key={product.id} product={product} listId={listId} listName={listName} index={(currentPage - 1) * pageSize + idx} headingAs={headingAs} priority={idx < priorityCount} />
          ))}
        </CardsInSteps>
      </div>

      {showPager && isPageBased && (
        <nav className="mt-8 flex flex-wrap items-center justify-center gap-1.5" aria-label={t('shop.pagination')}>
          <button type="button" onClick={() => goToPage(currentPage - 1)} disabled={currentPage === 1}
            className={`${pagerBtn} border-border hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40`} aria-label={t('common.previous')}>
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          {pageList(currentPage, totalPages).map((p, i) =>
            p === 'gap' ? (
              <span key={`gap-${i}`} className="px-1 text-muted-foreground" aria-hidden="true">…</span>
            ) : (
              <button key={p} type="button" onClick={() => goToPage(p)}
                aria-current={p === currentPage ? 'page' : undefined}
                aria-label={t('common.page', { n: fmt.number(p) })}
                className={`${pagerBtn} ${p === currentPage ? 'border-foreground bg-foreground text-background' : 'border-border hover:bg-secondary'}`}>
                {fmt.number(p)}
              </button>
            ),
          )}
          <button type="button" onClick={() => goToPage(currentPage + 1)} disabled={currentPage === totalPages}
            className={`${pagerBtn} border-border hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40`} aria-label={t('common.next')}>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </nav>
      )}

      {showPager && !isPageBased && (
        <div className="mt-8 flex flex-col items-center gap-2">
          {hasMore ? (
            <button type="button" onClick={() => setVisibleCount((c) => Math.min(c + stepCount, products.length))}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-input px-6 text-[15px] font-semibold transition-colors hover:bg-secondary">
              {t('shop.loadMore')}
            </button>
          ) : (
            <p className="text-sm text-muted-foreground">{t('shop.allShown', { count: fmt.number(products.length) })}</p>
          )}
        </div>
      )}
    </div>
  );
}

const ProductGrid = forwardRef<HTMLDivElement, ProductGridProps>(ProductGridImpl);
ProductGrid.displayName = 'ProductGrid';
export default ProductGrid;
