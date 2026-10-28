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

/**
 * Quick-add pill at the bottom right of the photo: visible on hover on desktop,
 * always visible on touch (no hover there — see @media (hover:none) below).
 */
const quickAdd = 'absolute bottom-3 right-3 inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-[13px] font-semibold text-foreground shadow-overlay transition-[opacity,transform] active:scale-[.98] md:h-11 md:opacity-0 md:focus-visible:opacity-100 md:group-hover:opacity-100 [@media(hover:none)]:opacity-100';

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
        className="group relative flex h-full flex-col overflow-hidden rounded-card border border-border bg-card transition-colors duration-300 hover:border-primary"
      >
        <div className="relative aspect-[1/1.05] overflow-hidden bg-photo">
          <Link to={href} onClick={handleSelectItem} tabIndex={-1} aria-hidden="true" className="absolute inset-0 block">
            <OptimizedImage
              src={product.images[0]}
              alt=""
              widths={[320, 480]}
              sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 300px"
              fit="contain"
              fallbackLabel
              className="absolute inset-3 transition-transform duration-[400ms] ease-out group-hover:scale-[1.03]"
            />
            {secondImage && !outOfStock && (
              <OptimizedImage
                src={secondImage}
                alt=""
                widths={[320, 480]}
                sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 300px"
                fit="contain"
                placeholder={false}
                className="absolute inset-0 hidden bg-photo p-3 opacity-0 transition-opacity duration-300 group-hover:opacity-100 md:block"
              />
            )}
          </Link>
          {outOfStock ? (
            <span className="absolute left-3 top-3 rounded-full bg-foreground/85 px-2.5 py-1 text-xs font-semibold text-background">
              {t('card.outOfStock')}
            </span>
          ) : discount > 0 ? (
            <span className="absolute left-3 top-3 rounded-full bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground">
              {t('price.off', { pct: fmt.number(discount) })}
            </span>
          ) : null}

          {!outOfStock && !needsOptions && (
            <button
              type="button"
              onClick={() => setQuickViewOpen(true)}
              aria-label={t('card.quickView', { name: product.name })}
              className="absolute right-3 top-3 hidden h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-foreground opacity-0 shadow-overlay transition-opacity hover:bg-secondary focus-visible:opacity-100 group-hover:opacity-100 md:inline-flex"
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          {!outOfStock && (needsOptions ? (
            <Link to={href} onClick={handleSelectItem} className={quickAdd}>
              {t('card.chooseOptions')}
            </Link>
          ) : (
            <button type="button" onClick={handleAdd} aria-label={t('card.addToCartAria', { name: product.name })} className={quickAdd}>
              <ShoppingCart className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              {t('product.addToCart')}
            </button>
          ))}
        </div>

        <div className="flex flex-1 flex-col gap-1.5 p-3.5 md:p-4">
          <h3 className="font-body text-[15px] font-medium leading-[1.45] tracking-normal text-foreground">
            <Link to={href} onClick={handleSelectItem} className="line-clamp-2 min-h-[2.9em] hover:text-brand-ink">
              {product.name}
            </Link>
          </h3>
          <Price price={product.price} originalPrice={product.originalPrice} size="sm" showDiscount={false} />
          {summary && <RatingInline average={summary.average} count={summary.count} className="text-xs" />}
          {hasMeta && (
            <p className="flex flex-wrap gap-x-2 gap-y-0.5 text-[13px] text-muted-foreground">
              {(product.soldCount ?? 0) > 0 && <span>{t('product.soldCount', { count: fmt.number(product.soldCount ?? 0) })}</span>}
              {product.showStockBadge && !outOfStock && <span>{t('product.inStockPcs', { count: fmt.number(product.stock) })}</span>}
            </p>
          )}

          {!needsOptions && (
            <div className="mt-auto pt-2">
              <button
                type="button"
                disabled={outOfStock}
                onClick={handleBuyNow}
                aria-label={t('card.buyNowAria', { name: product.name })}
                className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground transition-[background-color,transform] hover:bg-primary-hover active:scale-[.98] disabled:bg-secondary disabled:text-muted-foreground disabled:active:scale-100"
              >
                {outOfStock ? t('card.outOfStock') : t('card.buy')}
              </button>
            </div>
          )}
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
