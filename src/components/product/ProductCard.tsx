import { useState, memo, forwardRef, lazy, Suspense } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import type { Product } from '@/types';
import { useCart } from '@/contexts/CartContext';
import OptimizedImage from '@/components/ui/optimized-image';
import Price from '@/components/common/Price';
import RatingInline from '@/components/common/RatingInline';
import { dlSelectItem, toGA4Item, trackAddToCart } from '@/lib/pixelEvents';
import { flyToCart } from '@/lib/flyToCart';
import { useI18n } from '@/lib/i18n';
import { getDiscountPercent, useFormat } from '@/lib/format';
import { useReviewSummaries } from '@/hooks/useReviewSummary';
import { hasRequiredOptions } from '@/lib/product';
import { setBuyNowItem } from '@/lib/buyNowItem';

const QuickViewModal = lazy(() => import('@/components/product/QuickViewModal'));

interface ProductCardProps {
  product: Product;
  /** Kept for API compatibility; cards size to their container. */
  compact?: boolean;
  listId?: string;
  listName?: string;
  index?: number;
  headingAs?: 'h2' | 'h3';
  /** On the screen when the page opens: the photo is fetched at once. */
  priority?: boolean;
}

const IMG_SIZES = '(max-width: 640px) calc((100vw - 44px) / 2), (max-width: 1024px) 33vw, 252px';
// Bottom action row (FIX-01 §4). With 4px at the sides "Cart" still fits beside its icon on a 320px phone.
const outlineBtn = 'flex h-[34px] items-center justify-center gap-1 overflow-hidden rounded-lg bg-foreground px-1 text-xs font-bold leading-none text-background shadow-sm transition hover:bg-black active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-50 sm:h-9';
const primaryBtn = 'flex h-[34px] items-center justify-center gap-1 overflow-hidden rounded-lg bg-primary px-1 text-xs font-bold leading-none text-primary-foreground shadow-sm transition hover:bg-primary-hover active:scale-[.98] disabled:bg-secondary disabled:text-muted-foreground sm:h-9';

const ProductCard = forwardRef<HTMLElement, ProductCardProps>(function ProductCard({ product, listId, listName, index, headingAs: Heading = 'h3', priority = false }, ref) {
  const { addToCart } = useCart();
  const navigate = useNavigate();
  const [quickViewOpen, setQuickViewOpen] = useState(false);
  const { t } = useI18n();
  const fmt = useFormat();
  const summary = useReviewSummaries().get(product.id);

  const discount = getDiscountPercent(product.price, product.originalPrice);

  /**
   * Cards only show Buy Now for products with no options to choose, so there
   * is no variant to carry — anything with options links to the PDP instead.
   */
  const handleBuyNow = () => {
    setBuyNowItem({ productId: product.id, quantity: 1 });
    navigate('/checkout?mode=buynow');
  };
  const outOfStock = product.stock <= 0;
  const needsOptions = hasRequiredOptions(product);
  const href = `/product/${product.slug}`;
  const secondImage = product.images[1];

  const handleSelectItem = () => {
    if (listId && listName) {
      dlSelectItem(listId, listName, toGA4Item(product, 1, { index, item_list_id: listId, item_list_name: listName }));
    }
  };

  const handleAdd = (e: React.MouseEvent<HTMLButtonElement>) => {
    const origin = e.currentTarget;
    if (!addToCart(product)) {
      toast.error(t('toast.stockLimit'));
      return;
    }
    trackAddToCart({ id: product.id, name: product.name, price: product.price, category: product.category }, 1);
    flyToCart({ origin, imageUrl: product.images[0] });
    toast.success(t('toast.added'), { action: { label: t('toast.viewCart'), onClick: () => navigate('/cart') } });
  };

  const hasMeta = (product.soldCount ?? 0) > 0 || (product.showStockBadge && !outOfStock);

  return (
    <>
      <article
        ref={ref}
        className="group relative flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-gray-200/80 bg-white p-2.5 text-center shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_12px_28px_rgba(15,23,42,0.09)] sm:p-3"
      >
        {/* Full-bleed 1:1 photo (FIX-01 §5): cover, no padding, no box. */}
        <Link to={href} onClick={handleSelectItem} tabIndex={-1} aria-hidden="true" className="relative block aspect-square shrink-0 overflow-hidden rounded-xl bg-gray-50/70 ring-1 ring-inset ring-black/[0.04]">
          <OptimizedImage
            src={product.images[0]}
            alt={product.name}
            widths={[240, 320]}
            sizes={IMG_SIZES}
            fit="contain"
            priority={priority}
            fallbackLabel
            className="absolute inset-0 p-2.5 transition-transform duration-500 ease-out group-hover:scale-[1.04]"
          />
          {secondImage && !outOfStock && (
            <OptimizedImage
              src={secondImage}
              alt=""
              widths={[240, 320]}
              sizes="(max-width: 767px) 1px, (max-width: 1024px) 33vw, 252px"
              fit="contain"
              placeholder={false}
              className="absolute inset-0 hidden bg-gray-50 p-2.5 opacity-0 transition-opacity duration-300 group-hover:opacity-100 md:block"
            />
          )}
          {outOfStock ? (
            <span className="absolute left-2 top-2 z-10 rounded-md bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white shadow-sm">
              {t('card.outOfStock')}
            </span>
          ) : discount > 0 ? (
            <span className="absolute left-2 top-2 z-10 rounded-md bg-primary px-2 py-0.5 text-[11px] font-bold tabular-nums text-white shadow-sm">
              {t('price.off', { pct: fmt.number(discount) })}
            </span>
          ) : null}
        </Link>

        {!outOfStock && !needsOptions && (
          <button
            type="button"
            onClick={() => setQuickViewOpen(true)}
            aria-label={t('card.quickView', { name: product.name })}
            className="absolute right-2 top-2 z-10 hidden h-8 w-8 items-center justify-center rounded-full border border-gray-200/80 bg-white/95 text-gray-700 opacity-0 shadow-sm backdrop-blur-sm transition-opacity hover:bg-white focus-visible:opacity-100 group-hover:opacity-100 sm:inline-flex"
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
          </button>
        )}

        <div className="flex min-w-0 flex-1 flex-col items-center px-0.5 pt-2.5 text-center">
          <Heading className="w-full min-w-0 font-body text-[12.5px] font-semibold leading-[1.35] tracking-tight text-gray-900 sm:text-[13.5px]">
            <Link to={href} onClick={handleSelectItem} className="line-clamp-2 min-h-[2.7em] break-words hover:opacity-80">
              {product.name}
            </Link>
          </Heading>
          <Price price={product.price} originalPrice={product.originalPrice} size="sm" showDiscount={false} className="mb-3 mt-1 flex-wrap justify-center gap-1.5 tabular-nums [&>span:first-child]:text-[14px] [&>span:first-child]:font-extrabold sm:[&>span:first-child]:text-[15.5px]" />
          {summary && <RatingInline average={summary.average} count={summary.count} className="text-xs" />}
          {hasMeta && (
            <p className="mb-2 flex max-w-full flex-wrap justify-center gap-x-2 gap-y-0.5 text-[11px] text-gray-500">
              {(product.soldCount ?? 0) > 0 && <span>{t('product.soldCount', { count: fmt.number(product.soldCount ?? 0) })}</span>}
              {product.showStockBadge && !outOfStock && <span>{t('product.inStockPcs', { count: fmt.number(product.stock) })}</span>}
            </p>
          )}

          <div className="mt-auto w-full">
            {outOfStock ? (
              <button type="button" disabled className={`${primaryBtn} w-full`}>{t('card.outOfStock')}</button>
            ) : needsOptions ? (
              <Link to={href} onClick={handleSelectItem} className={`${outlineBtn} w-full`}>
                {t('card.chooseOptions')}
              </Link>
            ) : (
              <div className="grid w-full grid-cols-2 gap-1.5">
                <button type="button" onClick={handleAdd} aria-label={t('card.addToCartAria', { name: product.name })} className={outlineBtn}>
                  <ShoppingCart className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span className="truncate whitespace-nowrap">{t('product.addToCartShort')}</span>
                </button>
                <button type="button" onClick={handleBuyNow} aria-label={t('card.buyNowAria', { name: product.name })} className={primaryBtn}>
                  <span className="truncate whitespace-nowrap">{t('product.buyNowShort')}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </article>

      {quickViewOpen && (
        <Suspense fallback={null}>
          <QuickViewModal
            product={product}
            open={quickViewOpen}
            onClose={() => setQuickViewOpen(false)}
            onBuyNow={handleBuyNow}
            listId={listId}
            listName={listName}
            index={index}
          />
        </Suspense>
      )}
    </>
  );
});

export default memo(ProductCard);
