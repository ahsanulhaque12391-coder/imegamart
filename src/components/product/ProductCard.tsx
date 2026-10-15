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

  return (
    <>
      <article
        ref={ref}
        className="group relative flex h-full flex-col"
      >
        {/* Photo and its overlay buttons share one box, so the buttons sit on the photo. */}
        <div className="relative">
        <Link to={href} onClick={handleSelectItem} tabIndex={-1} aria-hidden="true" className="relative block aspect-[4/5] overflow-hidden rounded-2xl bg-secondary/60">
          <OptimizedImage
            src={product.images[0]}
            alt=""
            widths={[320, 480]}
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 300px"
            fit="contain"
            fallbackLabel
            className="absolute inset-0"
          />
          {secondImage && !outOfStock && (
            <OptimizedImage
              src={secondImage}
              alt=""
              widths={[320, 480]}
              sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 300px"
              fit="contain"
              placeholder={false}
              className="absolute inset-0 hidden bg-secondary opacity-0 transition-opacity duration-200 group-hover:opacity-100 md:block"
            />
          )}
          {outOfStock ? (
            <span className="absolute left-2.5 top-2.5 rounded-full bg-foreground/85 px-2.5 py-1 text-xs font-semibold text-background">
              {t('card.outOfStock')}
            </span>
          ) : discount > 0 ? (
            <span className="absolute left-2.5 top-2.5 rounded-full bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground">
              {t('price.off', { pct: fmt.number(discount) })}
            </span>
          ) : null}
        </Link>

        {!outOfStock && !needsOptions && (
          <>
            <button
              type="button"
              onClick={() => setQuickViewOpen(true)}
              aria-label={t('card.quickView', { name: product.name })}
              className="absolute right-2.5 top-2.5 hidden h-10 w-10 items-center justify-center rounded-full bg-background text-foreground opacity-0 shadow-sm transition-opacity focus-visible:opacity-100 group-hover:opacity-100 md:inline-flex"
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
            </button>
            {/* Desktop: the add button sits on the photo, shown on hover (phones keep the icon button below). */}
            <button
              type="button"
              onClick={handleAdd}
              aria-label={t('card.addToCartAria', { name: product.name })}
              className="absolute bottom-2.5 right-2.5 hidden h-10 items-center gap-1.5 rounded-full bg-background px-4 text-sm font-semibold text-foreground opacity-0 shadow-sm transition-all hover:bg-foreground hover:text-background focus-visible:opacity-100 group-hover:opacity-100 md:inline-flex"
            >
              <ShoppingCart className="h-4 w-4" aria-hidden="true" />{t('card.add')}
            </button>
          </>
        )}
        </div>

        <div className="flex flex-1 flex-col gap-1 px-0.5 pt-2.5">
          <h3 className="text-[15px] font-normal leading-[1.45] text-foreground md:text-base">
            <Link to={href} onClick={handleSelectItem} className="line-clamp-2 min-h-[2.9em] hover:text-primary">
              {product.name}
            </Link>
          </h3>
          {summary && <RatingInline average={summary.average} count={summary.count} />}

          <div className="mt-auto flex flex-col gap-3 pt-1">
            <Price price={product.price} originalPrice={product.originalPrice} size="sm" showDiscount={false} className="md:[&>span:first-child]:text-lg" />

            {needsOptions && !outOfStock ? (
              <Link
                to={href}
                onClick={handleSelectItem}
                className="inline-flex h-11 items-center justify-center rounded-full border border-primary px-3 text-sm font-semibold text-primary transition-colors hover:bg-primary/5"
              >
                {t('card.chooseOptions')}
              </Link>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={outOfStock}
                  onClick={handleBuyNow}
                  aria-label={t('card.buyNowAria', { name: product.name })}
                  className="inline-flex h-11 min-w-0 flex-1 items-center justify-center rounded-full bg-primary px-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:bg-secondary disabled:text-muted-foreground"
                >
                  {outOfStock ? t('card.outOfStock') : t('card.buy')}
                </button>
                <button
                  type="button"
                  disabled={outOfStock}
                  onClick={handleAdd}
                  aria-label={t('card.addToCartAria', { name: product.name })}
                  className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-input text-foreground transition-colors hover:border-foreground/40 hover:bg-secondary disabled:cursor-not-allowed disabled:text-muted-foreground/50 ${outOfStock ? '' : 'md:hidden'}`}
                >
                  <ShoppingCart className="h-[18px] w-[18px]" aria-hidden="true" />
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
