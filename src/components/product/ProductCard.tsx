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
}

const IMG_SIZES = '(max-width: 640px) calc((100vw - 44px) / 2), (max-width: 1024px) 33vw, 252px';
// Bottom action row (FIX-01 §4). The .pcard container query in index.css switches the
// cart button to icon-only whenever the card is too narrow for both labels.
const outlineBtn = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#C9CDD4] bg-card text-sm font-semibold text-foreground transition-[background-color,transform] hover:bg-secondary active:scale-[.98] disabled:cursor-not-allowed disabled:text-muted-foreground/50';
const primaryBtn = 'inline-flex items-center justify-center rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground transition-[background-color,transform] hover:bg-primary-hover active:scale-[.98] disabled:bg-secondary disabled:text-muted-foreground disabled:active:scale-100';

const ProductCard = forwardRef<HTMLElement, ProductCardProps>(function ProductCard({ product, listId, listName, index }, ref) {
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
        className="pcard group relative flex h-full flex-col overflow-hidden rounded-card border border-border bg-card transition-colors duration-300 hover:border-foreground/30"
      >
        {/* Full-bleed 1:1 photo (FIX-01 §5): cover, no padding, no box. */}
        <Link to={href} onClick={handleSelectItem} tabIndex={-1} aria-hidden="true" className="relative block aspect-square overflow-hidden bg-photo">
          <OptimizedImage
            src={product.images[0]}
            alt={product.name}
            widths={[320, 480, 640]}
            sizes={IMG_SIZES}
            fit="cover"
            fallbackLabel
            className="absolute inset-0 transition-transform duration-[400ms] ease-out group-hover:scale-[1.03]"
          />
          {secondImage && !outOfStock && (
            <OptimizedImage
              src={secondImage}
              alt=""
              widths={[320, 480, 640]}
              sizes={IMG_SIZES}
              fit="cover"
              placeholder={false}
              className="absolute inset-0 hidden bg-photo opacity-0 transition-opacity duration-300 group-hover:opacity-100 md:block"
            />
          )}
          {outOfStock ? (
            <span className="absolute left-2.5 top-2.5 rounded-chip bg-foreground/85 px-2 py-0.5 text-xs font-semibold text-background">
              {t('card.outOfStock')}
            </span>
          ) : discount > 0 ? (
            <span className="absolute left-2.5 top-2.5 rounded-chip bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground">
              {t('price.off', { pct: fmt.number(discount) })}
            </span>
          ) : null}
        </Link>

        {!outOfStock && !needsOptions && (
          <button
            type="button"
            onClick={() => setQuickViewOpen(true)}
            aria-label={t('card.quickView', { name: product.name })}
            className="absolute right-2.5 top-2.5 hidden h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-foreground opacity-0 transition-opacity hover:bg-secondary focus-visible:opacity-100 group-hover:opacity-100 md:inline-flex"
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
          </button>
        )}

        <div className="flex flex-1 flex-col gap-1.5 p-3 md:p-3.5">
          <h3 className="font-body text-[14.5px] font-medium leading-[1.45] tracking-normal text-foreground">
            <Link to={href} onClick={handleSelectItem} className="line-clamp-2 min-h-[2.9em] hover:text-brand-ink">
              {product.name}
            </Link>
          </h3>
          <Price price={product.price} originalPrice={product.originalPrice} size="sm" showDiscount={false} className="[&>span:first-child]:text-[17px]" />
          {summary && <RatingInline average={summary.average} count={summary.count} className="text-xs" />}
          {hasMeta && (
            <p className="flex flex-wrap gap-x-2 gap-y-0.5 text-[13px] text-muted-foreground">
              {(product.soldCount ?? 0) > 0 && <span>{t('product.soldCount', { count: fmt.number(product.soldCount ?? 0) })}</span>}
              {product.showStockBadge && !outOfStock && <span>{t('product.inStockPcs', { count: fmt.number(product.stock) })}</span>}
            </p>
          )}

          <div className="mt-auto pt-2.5">
            {outOfStock ? (
              <button type="button" disabled className={`${primaryBtn} h-11 w-full md:h-10`}>{t('card.outOfStock')}</button>
            ) : needsOptions ? (
              <Link to={href} onClick={handleSelectItem} className={`${outlineBtn} h-11 w-full md:h-10`}>
                {t('card.chooseOptions')}
              </Link>
            ) : (
              <div className="pcard-actions">
                <button type="button" onClick={handleAdd} aria-label={t('card.addToCartAria', { name: product.name })} className={`${outlineBtn} px-2`}>
                  <ShoppingCart className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span className="pcard-add-label whitespace-nowrap">{t('product.addToCart')}</span>
                </button>
                <button type="button" onClick={handleBuyNow} aria-label={t('card.buyNowAria', { name: product.name })} className={`${primaryBtn} whitespace-nowrap`}>
                  {t('product.buyNow')}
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
