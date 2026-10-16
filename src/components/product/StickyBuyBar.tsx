import { useEffect, useState, type RefObject } from 'react';
import { ShoppingCart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import OptimizedImage from '@/components/ui/optimized-image';
import Price from '@/components/common/Price';
import { useI18n } from '@/lib/i18n';
import type { Product } from '@/types';

interface StickyBuyBarProps {
  product: Product;
  /** The main CTA row. The bar appears only once this has scrolled out of view. */
  watchRef: RefObject<HTMLElement>;
  outOfStock: boolean;
  ctaLabel: string;
  onBuyNow: () => void;
  /** Takes the event so the fly-to-cart animation starts from this button. */
  onAddToCart: (e: React.MouseEvent<HTMLButtonElement>) => void;
}

/**
 * Persistent buy bar for long product pages.
 *
 * It exists to answer "how do I buy this?" once the real CTA is far above, so
 * it must not duplicate that CTA while both are on screen — it stays hidden
 * until the watched element leaves the viewport, and hides again on the way
 * back up. IntersectionObserver, not a scroll listener: no work per frame.
 */
export default function StickyBuyBar({
  product, watchRef, outOfStock, ctaLabel, onBuyNow, onAddToCart,
}: StickyBuyBarProps) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const target = watchRef.current;
    if (!target) return;

    // Deliberately a scroll listener rather than IntersectionObserver.
    //
    // On a phone the CTA starts BELOW the fold, so scrolling past it goes
    // not-intersecting -> not-intersecting: the intersection never changes and
    // IntersectionObserver never fires, leaving the bar hidden for the rest of
    // the page after a fast fling. Reading geometry on scroll always answers
    // the real question, and rAF-coalescing keeps it to one measurement per
    // painted frame.
    let frame = 0;
    const sync = () => {
      frame = 0;
      // Only once the CTA has passed ABOVE the viewport. Being below the fold
      // (not yet scrolled to) must not show it.
      setShown(target.getBoundingClientRect().bottom <= 0);
    };
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(sync);
    };

    sync();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [watchRef]);

  return (
    <div
      // A stable hook: when the bar is aria-hidden its contents leave the
      // accessibility tree, so role-based locators cannot find it to assert
      // that it is correctly hidden.
      data-sticky-buy-bar=""
      // Kept mounted so it can transition, and hidden from assistive tech and
      // the tab order while off screen.
      aria-hidden={!shown}
      className={[
        // Phones: sits just above the floating tab bar instead of under it.
        'fixed inset-x-0 bottom-[calc(max(env(safe-area-inset-bottom),6px)+3.75rem)] z-30 border-t border-border bg-background/95 backdrop-blur md:bottom-0 md:z-40',
        'pb-2.5 pt-2.5 shadow-overlay transition-all duration-200 md:pb-[max(env(safe-area-inset-bottom),10px)]',
        shown ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-4 opacity-0',
      ].join(' ')}
    >
      <div className="container flex items-center gap-3">
        <OptimizedImage
          src={product.images[0]} alt="" widths={[128]} sizes="48px" fit="contain" placeholder={false}
          className="hidden h-12 w-12 shrink-0 rounded-md border border-border bg-white sm:block"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium leading-tight">{product.name}</p>
          <Price price={product.price} originalPrice={product.originalPrice} size="sm" />
        </div>
        <div className="flex shrink-0 gap-2">
          {/* Phones get the icon only, so both actions fit beside the price. */}
          <Button
            variant="primaryOutline" className="min-w-11 px-3 sm:px-4" aria-label={t('product.addToCart')}
            onClick={onAddToCart} disabled={outOfStock} tabIndex={shown ? undefined : -1}
          >
            <ShoppingCart aria-hidden="true" /><span className="hidden sm:inline">{t('product.addToCart')}</span>
          </Button>
          <Button onClick={onBuyNow} disabled={outOfStock} tabIndex={shown ? undefined : -1}>
            {ctaLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
