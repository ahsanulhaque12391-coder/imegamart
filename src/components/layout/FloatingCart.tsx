import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { useFloatingAvoid } from '@/hooks/useFloatingAvoid';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { isListPage } from '@/lib/storeLinks';

/**
 * Desktop checkout shortcut while browsing (home and the pages that list products), shown once the
 * cart has items. It steps aside when the footer is on screen so it never sits
 * over footer links or contact details; the sticky header cart remains available.
 */
export default function FloatingCart() {
  const { itemCount, subtotal } = useCart();
  const { t } = useI18n();
  const fmt = useFormat();
  const location = useLocation();
  const pillRef = useRef<HTMLAnchorElement>(null);
  const [footerVisible, setFooterVisible] = useState(false);
  const onBrowsingPage = location.pathname === '/' || isListPage(location.pathname);
  const covering = useFloatingAvoid(pillRef, itemCount > 0 && onBrowsingPage);

  useEffect(() => {
    const handler = () => {
      const el = pillRef.current;
      if (!el) return;
      el.classList.remove('cart-bump');
      void el.offsetWidth;
      el.classList.add('cart-bump');
    };
    window.addEventListener('cart:bump', handler);
    return () => window.removeEventListener('cart:bump', handler);
  }, []);

  useEffect(() => {
    if (!onBrowsingPage) return;
    const footer = document.querySelector('footer');
    if (!footer || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(([entry]) => setFooterVisible(entry.isIntersecting));
    obs.observe(footer);
    return () => obs.disconnect();
  }, [onBrowsingPage, location.pathname]);

  if (itemCount === 0 || !onBrowsingPage || footerVisible) return null;

  return (
    <Link
      ref={pillRef}
      to="/checkout"
      aria-hidden={covering || undefined}
      tabIndex={covering ? -1 : undefined}
      className={`fixed bottom-[88px] right-6 z-30 hidden items-center gap-4 rounded-lg border border-border bg-card py-2 pl-4 pr-2 shadow-overlay transition-[opacity,border-color] duration-200 hover:border-foreground/30 md:flex ${covering ? 'pointer-events-none opacity-0' : ''}`}
    >
      <span className="flex flex-col leading-tight">
        <span className="text-sm text-muted-foreground">{t('cart.items', { count: fmt.number(itemCount) })}</span>
        <span className="text-base font-bold tabular-nums">{fmt.price(subtotal)}</span>
      </span>
      <span className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-sm font-semibold text-primary-foreground">
        {t('cart.checkout')}
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </span>
    </Link>
  );
}
