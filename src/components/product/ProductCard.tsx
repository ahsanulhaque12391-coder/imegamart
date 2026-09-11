import { useState, useMemo, memo, forwardRef, lazy, Suspense, useCallback } from 'react';
import { Link } from 'react-router-dom';
import type { Product } from '@/types';
import { Star, ShoppingCart, Zap, Eye } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
const BuyNowCheckout = lazy(() => import('@/components/checkout/BuyNowCheckout'));
const QuickViewModal = lazy(() => import('@/components/product/QuickViewModal'));
import OptimizedImage from '@/components/ui/optimized-image';
import { dlSelectItem, toGA4Item } from '@/lib/pixelEvents';
import { flyToCart } from '@/lib/flyToCart';
import { useI18n } from '@/lib/i18n';

interface ProductCardProps {
  product: Product;
  compact?: boolean;
  listId?: string;
  listName?: string;
  index?: number;
}

/** Collect all displayable images: main images + variant images (deduplicated) */
function getAllImages(product: Product): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const add = (url: string) => {
    if (url && !seen.has(url)) { seen.add(url); result.push(url); }
  };
  product.images.forEach(add);
  product.variants?.forEach(v => {
    if (v.image) add(v.image);
    v.images?.forEach(add);
  });
  return result;
}

const ProductCard = forwardRef<HTMLDivElement, ProductCardProps>(function ProductCard({ product, compact, listId, listName, index }, ref) {
  const { addToCart } = useCart();
  const [buyNowOpen, setBuyNowOpen] = useState(false);
  const [quickViewOpen, setQuickViewOpen] = useState(false);
  const [activeImg, setActiveImg] = useState(0);
  const { t } = useI18n();
  const discount = product.originalPrice
    ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
    : 0;
  const outOfStock = product.stock === 0;

  const allImages = useMemo(() => getAllImages(product), [product]);
  const hasMultiple = allImages.length > 1;

  const handleSelectItem = () => {
    if (listId && listName) {
      const item = toGA4Item(product, 1, { index, item_list_id: listId, item_list_name: listName });
      dlSelectItem(listId, listName, item);
    }
  };

  const handleMouseLeave = useCallback(() => setActiveImg(0), []);

  return (
    <>
      <article
        ref={ref}
        className="group relative bg-card rounded-3xl overflow-hidden flex flex-col h-full transition-all duration-700 ease-out shadow-[0_2px_12px_-4px_hsl(0_0%_0%/0.04)] hover:shadow-[0_20px_60px_-15px_hsl(0_0%_0%/0.1)] hover:-translate-y-1.5"
      >
        {/* Image */}
        <Link
          to={`/product/${product.slug}`}
          onClick={handleSelectItem}
          className="block relative overflow-hidden bg-secondary/20 aspect-[4/5]"
          tabIndex={-1}
          aria-hidden="true"
          onMouseLeave={hasMultiple ? handleMouseLeave : undefined}
        >
          {/* All images stacked */}
          {allImages.map((src, i) => (
            <div
              key={src}
              className={`absolute inset-0 transition-opacity duration-700 ${i === activeImg ? 'opacity-100 z-[1]' : 'opacity-0 z-0'}`}
            >
              {(i === 0 || i === activeImg) && (
                <OptimizedImage
                  src={src}
                  alt={`${product.name}${i > 0 ? ` - ${i + 1}` : ''}`}
                  widths={[300, 600]}
                  className="w-full h-full group-hover:scale-105 transition-transform duration-[900ms] ease-out"
                />
              )}
            </div>
          ))}

          {/* Hover zones */}
          {hasMultiple && (
            <div className="absolute inset-0 z-[2] hidden group-hover:flex">
              {allImages.slice(0, 5).map((_, i) => (
                <div key={i} className="flex-1 h-full" onMouseEnter={() => setActiveImg(i)} />
              ))}
            </div>
          )}

          {/* Image dots */}
          {hasMultiple && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-[3] hidden group-hover:flex gap-1.5">
              {allImages.slice(0, 5).map((_, i) => (
                <span
                  key={i}
                  className={`rounded-full transition-all duration-500 ${i === activeImg ? 'bg-foreground w-5 h-1.5' : 'bg-foreground/20 w-1.5 h-1.5'}`}
                />
              ))}
            </div>
          )}

          {outOfStock && (
            <div className="absolute inset-0 z-[4] bg-background/60 backdrop-blur-sm flex items-center justify-center">
              <span className="text-foreground font-heading font-semibold text-xs tracking-wider uppercase px-5 py-2 rounded-full bg-background/80 backdrop-blur-md">{t('card.outOfStock')}</span>
            </div>
          )}
          {discount > 0 && !outOfStock && (
            <span className="absolute top-3 left-3 z-[4] bg-primary text-primary-foreground text-[10px] font-bold px-3 py-1.5 rounded-full tracking-wide" aria-label={`${discount}% ${t('product.discount')}`}>
              -{discount}%
            </span>
          )}
        </Link>

        {/* Quick View button — top-right of image, always visible on mobile, fades in on desktop hover */}
        {!outOfStock && (
          <button
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); setQuickViewOpen(true); }}
            aria-label={`${product.name} — দ্রুত দেখুন`}
            className="absolute top-3 right-3 z-[5] w-9 h-9 rounded-full bg-card/90 backdrop-blur-md border border-border/40 shadow-sm hidden md:flex items-center justify-center text-foreground hover:bg-primary hover:text-primary-foreground hover:border-transparent hover:scale-110 active:scale-95 transition-all duration-300 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none"
          >
            <Eye className="w-4 h-4" />
          </button>
        )}

        {/* Content */}
        <div className={`flex flex-col flex-1 ${compact ? 'p-3.5 md:p-5' : 'p-4 md:p-6'}`}>
          <Link to={`/product/${product.slug}`} onClick={handleSelectItem}>
            <h3 className={`font-medium line-clamp-2 hover:text-primary transition-colors duration-500 leading-snug mb-2 min-h-[2.5em] ${compact ? 'text-xs' : 'text-[13px] md:text-sm'}`}>
              {product.name}
            </h3>
          </Link>

          {!compact && product.rating > 0 && (
            <div className="flex items-center gap-1.5 mb-3" aria-label={`${product.rating} / 5, ${product.reviewCount} ${t('product.reviews')}`}>
              <Star className="w-3.5 h-3.5 fill-accent text-accent shrink-0" aria-hidden="true" />
              <span className="text-[11px] font-semibold">{product.rating}</span>
              <span className="text-[11px] text-muted-foreground/60">({product.reviewCount})</span>
            </div>
          )}

          <div className="mt-auto">
            {/* Price */}
            <div className="flex items-baseline gap-2.5 mb-4">
              <span className={`font-bold text-foreground ${compact ? 'text-sm' : 'text-base md:text-lg'}`}>
                ৳{product.price.toLocaleString()}
              </span>
              {product.originalPrice && (
                <span className="text-[10px] md:text-xs text-muted-foreground/50 line-through">
                  ৳{product.originalPrice.toLocaleString()}
                </span>
              )}
            </div>

            {/* Action buttons — always visible under price */}
            <div className="flex gap-2 transition-all duration-500 ease-out">
              <button
                disabled={outOfStock}
                onClick={(e) => {
                  e.preventDefault();
                  addToCart(product);
                  flyToCart({
                    origin: e.currentTarget,
                    imageUrl: product.images[0],
                  });
                }}
                aria-label={`${product.name} ${t('product.addToCart')}`}
                className="flex-1 inline-flex items-center justify-center gap-1.5 h-10 md:h-11 text-[11px] md:text-xs font-medium border border-border/40 rounded-full hover:bg-secondary/50 hover:border-primary/15 active:scale-[0.97] transition-all duration-500 disabled:opacity-30 focus-visible:ring-2 focus-visible:ring-primary/20 focus-visible:outline-none"
              >
                <ShoppingCart className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">{t('card.cart')}</span>
              </button>
              <button
                disabled={outOfStock}
                onClick={(e) => { e.preventDefault(); setBuyNowOpen(true); }}
                aria-label={`${product.name} ${t('product.buyNow')}`}
                className="flex-1 inline-flex items-center justify-center gap-1.5 h-10 md:h-11 text-[11px] md:text-xs font-semibold bg-primary text-primary-foreground rounded-full hover:bg-primary/90 active:scale-[0.97] transition-all duration-500 disabled:opacity-30 focus-visible:ring-2 focus-visible:ring-primary/20 focus-visible:outline-none"
              >
                <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {t('card.buy')}
              </button>
            </div>
          </div>
        </div>
      </article>
      {buyNowOpen && (
        <Suspense fallback={null}>
          <BuyNowCheckout open={buyNowOpen} onClose={() => setBuyNowOpen(false)} product={product} layout="quick" />
        </Suspense>
      )}
      {quickViewOpen && (
        <Suspense fallback={null}>
          <QuickViewModal
            product={product}
            open={quickViewOpen}
            onClose={() => setQuickViewOpen(false)}
            onBuyNow={() => setBuyNowOpen(true)}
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
