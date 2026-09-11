import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ShoppingBag, ArrowRight } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { useI18n } from '@/lib/i18n';

/**
 * Floating quick-checkout pill.
 * - Hidden when cart is empty, on /cart, /checkout and admin routes.
 * - Sits above mobile bottom nav (mb offset on mobile only).
 * - Reuses the same `data-cart-target` so fly-to-cart can also land here on mobile.
 * - Bumps on `cart:bump` events for parity with the header icon.
 */
export default function FloatingCart() {
  const { items, itemCount, subtotal } = useCart();
  const { t } = useI18n();
  const location = useLocation();
  const pillRef = useRef<HTMLAnchorElement>(null);
  const [visible, setVisible] = useState(false);

  // Hide on cart/checkout pages — redundant there.
  const hiddenRoute =
    location.pathname.startsWith('/cart') ||
    location.pathname.startsWith('/checkout') ||
    location.pathname.startsWith('/order-confirmed') ||
    location.pathname.startsWith('/bkash');

  // Smooth mount/unmount transition
  useEffect(() => {
    if (itemCount > 0 && !hiddenRoute) {
      const id = window.setTimeout(() => setVisible(true), 30);
      return () => window.clearTimeout(id);
    }
    setVisible(false);
  }, [itemCount, hiddenRoute]);

  // Bounce when cart updates (shared event from flyToCart)
  useEffect(() => {
    const handler = () => {
      const el = pillRef.current;
      if (!el) return;
      el.classList.remove('cart-bump');
      void el.offsetWidth;
      el.classList.add('cart-bump');
      window.setTimeout(() => el.classList.remove('cart-bump'), 850);
    };
    window.addEventListener('cart:bump', handler);
    return () => window.removeEventListener('cart:bump', handler);
  }, []);

  if (itemCount === 0 || hiddenRoute) return null;

  // Show preview thumbnails (max 3 stacked)
  const previewItems = items.slice(0, 3);

  return (
    <div
      className={`hidden md:block fixed left-1/2 -translate-x-1/2 z-40 px-3 w-full max-w-[300px] md:max-w-md pointer-events-none
        bottom-[78px] md:bottom-6
        transition-all duration-500 ease-out
        ${visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'}`}
      aria-hidden={!visible}
    >
      <Link
        ref={pillRef}
        to="/checkout"
        className="pointer-events-auto group flex items-center gap-2 md:gap-3 w-full px-2 py-1.5 md:px-3 md:py-2.5 rounded-full
          bg-primary text-primary-foreground
          shadow-[0_8px_24px_-8px_hsl(var(--primary)/0.5),0_3px_10px_-4px_hsl(0_0%_0%/0.15)]
          ring-1 ring-primary/20
          hover:shadow-[0_16px_40px_-10px_hsl(var(--primary)/0.65),0_6px_16px_-4px_hsl(0_0%_0%/0.18)]
          active:scale-[0.98] transition-all duration-300"
        aria-label={`${t('nav.cart')} — ${itemCount} ${t('nav.cart')}, ৳${subtotal}`}
      >
        {/* Thumbnails */}
        <div className="flex -space-x-1.5 md:-space-x-2 shrink-0">
          {previewItems.map((item, idx) => (
            <div
              key={`${item.product.id}-${idx}`}
              className="w-7 h-7 md:w-9 md:h-9 rounded-full overflow-hidden ring-2 ring-primary-foreground/90 bg-background"
              style={{ zIndex: previewItems.length - idx }}
            >
              {item.product.images?.[0] ? (
                <img
                  src={item.product.images[0]}
                  alt=""
                  className="w-full h-full object-cover"
                  loading="lazy"
                  decoding="async"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-secondary">
                  <ShoppingBag className="w-3 h-3 md:w-4 md:h-4 text-muted-foreground" />
                </div>
              )}
            </div>
          ))}
          {items.length > 3 && (
            <div className="w-7 h-7 md:w-9 md:h-9 rounded-full ring-2 ring-primary-foreground/90 bg-primary-foreground/15 backdrop-blur flex items-center justify-center text-[9px] md:text-[10px] font-bold">
              +{items.length - 3}
            </div>
          )}
        </div>

        {/* Label + total */}
        <div className="flex-1 min-w-0 flex flex-col leading-tight">
          <span className="text-[9px] md:text-[11px] font-medium opacity-85">
            {itemCount} {t('nav.cart')}
          </span>
          <span className="text-[12px] md:text-sm font-bold tracking-tight">৳{subtotal.toLocaleString()}</span>
        </div>

        {/* CTA */}
        <span className="flex items-center gap-1 md:gap-1.5 px-2 py-1 md:px-3 md:py-1.5 rounded-full bg-primary-foreground/15 backdrop-blur-sm text-[10px] md:text-[12px] font-semibold shrink-0 group-hover:bg-primary-foreground/25 transition-colors">
          {t('cart.checkout') || 'চেকআউট'}
          <ArrowRight className="w-3 h-3 md:w-3.5 md:h-3.5 transition-transform group-hover:translate-x-0.5" />
        </span>
      </Link>
    </div>
  );
}
