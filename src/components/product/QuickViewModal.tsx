import { useState } from 'react';
import { Link } from 'react-router-dom';
import { X, ShoppingCart, Zap, Star, ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import OptimizedImage from '@/components/ui/optimized-image';
import { useCart } from '@/contexts/CartContext';
import { useI18n } from '@/lib/i18n';
import { dlSelectItem, toGA4Item } from '@/lib/pixelEvents';
import { flyToCart } from '@/lib/flyToCart';
import type { Product } from '@/types';

interface QuickViewModalProps {
  product: Product;
  open: boolean;
  onClose: () => void;
  onBuyNow?: () => void;
  listId?: string;
  listName?: string;
  index?: number;
}

function getAllImages(p: Product): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (u: string) => { if (u && !seen.has(u)) { seen.add(u); out.push(u); } };
  p.images.forEach(add);
  p.variants?.forEach(v => {
    if (v.image) add(v.image);
    v.images?.forEach(add);
  });
  return out;
}

export default function QuickViewModal({
  product,
  open,
  onClose,
  onBuyNow,
  listId,
  listName,
  index,
}: QuickViewModalProps) {
  const { addToCart } = useCart();
  const { t } = useI18n();
  const [activeImg, setActiveImg] = useState(0);
  const [qty, setQty] = useState(1);

  const images = getAllImages(product);
  const discount = product.originalPrice
    ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
    : 0;
  const outOfStock = product.stock === 0;
  const lowStock = product.stock > 0 && product.stock <= 10;

  const trackSelect = () => {
    if (listId && listName) {
      const item = toGA4Item(product, qty, { index, item_list_id: listId, item_list_name: listName });
      dlSelectItem(listId, listName, item);
    }
  };

  const handleAdd = (e: React.MouseEvent<HTMLButtonElement>) => {
    addToCart(product, qty);
    // Fly from the modal's currently-displayed image (more recognisable than the button).
    const galleryImg = e.currentTarget
      .closest('[role="dialog"]')
      ?.querySelector<HTMLImageElement>('img[data-quickview-active="true"]');
    flyToCart({
      origin: galleryImg ?? e.currentTarget,
      imageEl: galleryImg,
      imageUrl: images[activeImg],
    });
    onClose();
  };

  const handleBuy = () => {
    trackSelect();
    onClose();
    onBuyNow?.();
  };

  const next = () => setActiveImg(i => (i + 1) % Math.max(images.length, 1));
  const prev = () => setActiveImg(i => (i - 1 + images.length) % Math.max(images.length, 1));

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-4xl p-0 overflow-hidden border-border/30 rounded-3xl">
        <DialogTitle className="sr-only">{product.name}</DialogTitle>
        <DialogDescription className="sr-only">
          Quick view of {product.name} — price, images and add to cart
        </DialogDescription>

        <div className="grid md:grid-cols-2 max-h-[85vh] md:max-h-[80vh]">
          {/* ── Image gallery ── */}
          <div className="relative bg-secondary/20 flex flex-col">
            <div className="relative aspect-square md:aspect-auto md:h-full overflow-hidden">
              {images.map((src, i) => (
                <div
                  key={src}
                  className={`absolute inset-0 transition-opacity duration-500 ${i === activeImg ? 'opacity-100 z-[1]' : 'opacity-0 z-0'}`}
                >
                  <OptimizedImage
                    src={src}
                    alt={`${product.name}${i > 0 ? ` - ${i + 1}` : ''}`}
                    widths={[600, 900]}
                    className="w-full h-full object-contain"
                  />
                </div>
              ))}

              {/* Discount badge */}
              {discount > 0 && !outOfStock && (
                <span className="absolute top-4 left-4 z-[3] bg-primary text-primary-foreground text-xs font-bold px-3 py-1.5 rounded-full">
                  -{discount}%
                </span>
              )}

              {/* Out of stock */}
              {outOfStock && (
                <div className="absolute inset-0 z-[4] bg-background/60 backdrop-blur-sm flex items-center justify-center">
                  <span className="text-foreground font-semibold text-sm tracking-wider uppercase px-5 py-2 rounded-full bg-background/90">
                    {t('card.outOfStock')}
                  </span>
                </div>
              )}

              {/* Image nav arrows */}
              {images.length > 1 && (
                <>
                  <button
                    onClick={prev}
                    aria-label="Previous image"
                    className="absolute left-3 top-1/2 -translate-y-1/2 z-[3] w-9 h-9 rounded-full bg-background/80 backdrop-blur-md shadow-md flex items-center justify-center hover:bg-background transition-all duration-300 active:scale-95"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    onClick={next}
                    aria-label="Next image"
                    className="absolute right-3 top-1/2 -translate-y-1/2 z-[3] w-9 h-9 rounded-full bg-background/80 backdrop-blur-md shadow-md flex items-center justify-center hover:bg-background transition-all duration-300 active:scale-95"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>

            {/* Thumbnails */}
            {images.length > 1 && (
              <div className="flex gap-2 p-3 overflow-x-auto scrollbar-hide bg-card border-t border-border/20">
                {images.slice(0, 8).map((src, i) => (
                  <button
                    key={src}
                    onClick={() => setActiveImg(i)}
                    aria-label={`View image ${i + 1}`}
                    className={`shrink-0 w-14 h-14 rounded-xl overflow-hidden border-2 transition-all duration-300 ${
                      i === activeImg ? 'border-primary scale-105' : 'border-transparent opacity-60 hover:opacity-100'
                    }`}
                  >
                    <OptimizedImage src={src} alt="" widths={[120]} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* ── Details ── */}
          <div className="flex flex-col p-6 md:p-8 overflow-y-auto">
            {/* Close */}
            <button
              onClick={onClose}
              aria-label="Close quick view"
              className="absolute top-3 right-3 z-10 w-9 h-9 rounded-full bg-card/80 backdrop-blur-md border border-border/40 flex items-center justify-center hover:bg-secondary transition-all duration-300"
            >
              <X className="w-4 h-4" />
            </button>

            {product.brand && (
              <p className="text-[10px] uppercase tracking-[0.18em] font-semibold text-muted-foreground/70 mb-2">
                {product.brand}
              </p>
            )}

            <h2 className="text-xl md:text-2xl font-heading font-bold leading-snug mb-3 pr-10">
              {product.name}
            </h2>

            {/* Rating */}
            {product.rating > 0 && (
              <div className="flex items-center gap-2 mb-4">
                <div className="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map(s => (
                    <Star
                      key={s}
                      className={`w-3.5 h-3.5 ${s <= Math.round(product.rating) ? 'fill-accent text-accent' : 'text-muted-foreground/20'}`}
                    />
                  ))}
                </div>
                <span className="text-xs font-semibold">{product.rating.toFixed(1)}</span>
                <span className="text-xs text-muted-foreground/60">({product.reviewCount})</span>
              </div>
            )}

            {/* Price */}
            <div className="flex items-baseline gap-3 mb-5">
              <span className="text-2xl md:text-3xl font-bold text-primary">
                ৳{product.price.toLocaleString()}
              </span>
              {product.originalPrice && (
                <span className="text-sm text-muted-foreground/60 line-through">
                  ৳{product.originalPrice.toLocaleString()}
                </span>
              )}
            </div>

            {/* Short description */}
            {(product.shortDescription || product.description) && (
              <p className="text-sm text-muted-foreground leading-relaxed line-clamp-3 mb-5">
                {product.shortDescription || product.description}
              </p>
            )}

            {/* Stock indicator */}
            {lowStock && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-warning/10 text-[11px] font-semibold text-foreground mb-5 self-start">
                <span className="w-1.5 h-1.5 rounded-full bg-warning animate-pulse" />
                মাত্র {product.stock} টি বাকি
              </div>
            )}

            {/* Quantity */}
            <div className="flex items-center gap-4 mb-6">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">পরিমাণ</span>
              <div className="inline-flex items-center border border-border/40 rounded-full overflow-hidden">
                <button
                  onClick={() => setQty(q => Math.max(1, q - 1))}
                  disabled={qty <= 1}
                  className="w-9 h-9 flex items-center justify-center hover:bg-secondary disabled:opacity-30 transition-colors"
                  aria-label="Decrease quantity"
                >−</button>
                <span className="w-10 text-center text-sm font-semibold tabular-nums">{qty}</span>
                <button
                  onClick={() => setQty(q => Math.min(product.stock || 99, q + 1))}
                  disabled={qty >= (product.stock || 99)}
                  className="w-9 h-9 flex items-center justify-center hover:bg-secondary disabled:opacity-30 transition-colors"
                  aria-label="Increase quantity"
                >+</button>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-col gap-2.5 mt-auto">
              <div className="flex gap-2.5">
                <Button
                  variant="outline"
                  size="lg"
                  disabled={outOfStock}
                  onClick={(e) => handleAdd(e)}
                  className="flex-1 rounded-full"
                >
                  <ShoppingCart className="w-4 h-4 mr-2" />
                  কার্টে যোগ করুন
                </Button>
                <Button
                  size="lg"
                  disabled={outOfStock}
                  onClick={handleBuy}
                  className="flex-1 rounded-full"
                >
                  <Zap className="w-4 h-4 mr-2" />
                  এখনই কিনুন
                </Button>
              </div>
              <Link
                to={`/product/${product.slug}`}
                onClick={() => { trackSelect(); onClose(); }}
                className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-primary transition-colors duration-300 py-2"
              >
                বিস্তারিত দেখুন
                <ExternalLink className="w-3 h-3" />
              </Link>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
