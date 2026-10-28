import { useState, useEffect, useRef, useMemo } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ShoppingCart, Menu, User, PackageSearch } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { useMobileMenu } from '@/contexts/MobileMenuContext';
import { useCategories } from '@/hooks/useCategories';
import { useProducts } from '@/hooks/useProducts';
import { useSiteSettings } from '@/lib/siteSettings';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import InstantSearch from '@/components/search/InstantSearch';
import SiteLogo from '@/components/layout/SiteLogo';

/** Icon + 13px label actions on the white main row (reference-desktop.png). */
const action = 'relative inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-foreground transition-colors hover:bg-secondary';
const iconOnly = 'relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-foreground transition-colors hover:bg-secondary';
/** Category row: 44px, 13–14px 500; the active link gets brand-ink text and a 2px red underline. */
const catLink = 'relative inline-flex h-11 shrink-0 items-center whitespace-nowrap px-1 text-[14px] font-medium text-foreground transition-colors hover:text-brand-ink after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary after:opacity-0 aria-[current=page]:text-brand-ink aria-[current=page]:after:opacity-100';
// 44px hit area inside the 32px bar: the extra height is invisible (no background).
const utilLink = '-my-1.5 inline-flex min-h-11 items-center px-1 text-xs text-background/80 transition-colors hover:text-background';

export default function Header() {
  const [searchQuery, setSearchQuery] = useState('');
  const { itemCount } = useCart();
  const cartLinkRef = useRef<HTMLAnchorElement>(null);
  const cartCountRef = useRef<HTMLSpanElement>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const settings = useSiteSettings();
  const { open: openMenu, close: closeMenu } = useMobileMenu();
  const { data: categories = [] } = useCategories();
  const { data: products } = useProducts();
  const { t } = useI18n();
  const fmt = useFormat();
  const { customer } = useCustomerAuth();

  // Only offer categories that actually contain products (once the catalogue is known).
  const menuCategories = useMemo(() => {
    const active = categories.filter((c) => c.isActive);
    if (!products) return active;
    const counts = new Map<string, number>();
    products.forEach((p) => counts.set(p.categorySlug, (counts.get(p.categorySlug) ?? 0) + 1));
    return active.filter((c) => (counts.get(c.slug) ?? 0) > 0);
  }, [categories, products]);

  // Fly-to-cart feedback on the cart icon and count badge.
  useEffect(() => {
    const handler = () => {
      for (const [el, cls] of [[cartLinkRef.current, 'cart-bump'], [cartCountRef.current, 'cart-count-pop']] as const) {
        if (!el) continue;
        el.classList.remove(cls);
        void el.offsetWidth;
        el.classList.add(cls);
      }
    };
    window.addEventListener('cart:bump', handler);
    return () => window.removeEventListener('cart:bump', handler);
  }, []);

  useEffect(() => { closeMenu(); }, [location.pathname, location.search, closeMenu]);

  const submitSearch = () => {
    const q = searchQuery.trim();
    if (!q) return;
    navigate(`/shop?search=${encodeURIComponent(q)}`);
    setSearchQuery('');
  };

  const activeCat = new URLSearchParams(location.search).get('cat');
  const onShop = location.pathname === '/shop';
  const cartLabel = itemCount > 0 ? t('nav.cartWithCount', { count: fmt.number(itemCount) }) : t('nav.cart');
  const cartBadge = itemCount > 0 && (
    <span
      ref={cartCountRef}
      aria-hidden="true"
      className="absolute -right-0.5 -top-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold leading-none text-primary-foreground ring-2 ring-card"
    >
      {itemCount > 99 ? '99+' : fmt.number(itemCount)}
    </span>
  );

  return (
    <header className="sticky top-0 z-40 bg-card" role="banner">
      {/* Ink utility bar — only links that already exist. */}
      <div className="hidden bg-foreground text-background md:block">
        <div className="container flex h-8 items-center justify-end gap-5">
          <Link to="/track-order" className={utilLink}>{t('nav.trackOrder')}</Link>
          <Link to="/faq" className={utilLink}>{t('nav.faq')}</Link>
          <Link to="/contact" className={utilLink}>{t('nav.contact')}</Link>
        </div>
      </div>

      {/* White main row */}
      <div className="border-b border-border">
        <div className="container flex h-14 items-center gap-2 md:h-[72px] md:gap-5">
          <button type="button" onClick={openMenu} className={`${iconOnly} -ml-2 lg:hidden`} aria-label={t('menu.open')}>
            <Menu className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
          </button>

          <Link to="/" className="flex shrink-0 items-center rounded-lg py-1" aria-label={`${settings.siteName} — ${t('nav.home')}`}>
            <SiteLogo variant="header" alt={settings.siteName} />
          </Link>

          <InstantSearch
            value={searchQuery}
            onChange={setSearchQuery}
            onSubmit={submitSearch}
            onClose={() => {}}
            inputId="header-search"
            placeholder={t('search.placeholder')}
            className="mx-auto hidden min-w-0 max-w-2xl flex-1 md:block"
          />

          <div className="ml-auto flex shrink-0 items-center gap-0.5 md:ml-0 md:gap-1">
            <Link to="/track-order" className={`${action} hidden lg:inline-flex`}>
              <PackageSearch className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              {t('nav.trackOrder')}
            </Link>
            <Link
              to={customer ? '/profile' : '/login'}
              className={`${iconOnly} md:hidden`}
              aria-label={customer ? t('nav.profile') : t('nav.login')}
            >
              <User className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
              {customer && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-success ring-2 ring-card" aria-hidden="true" />}
            </Link>
            <Link to={customer ? '/profile' : '/login'} className={`${action} hidden md:inline-flex`}>
              <User className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              {customer ? t('nav.profile') : t('nav.login')}
              {customer && <span className="absolute right-1 top-1.5 h-2 w-2 rounded-full bg-success ring-2 ring-card" aria-hidden="true" />}
            </Link>
            <Link ref={cartLinkRef} data-cart-target to="/cart" className={`${iconOnly} md:hidden`} aria-label={cartLabel}>
              <ShoppingCart className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
              {cartBadge}
            </Link>
            <Link data-cart-target to="/cart" className={`${action} hidden md:inline-flex`} aria-label={cartLabel}>
              <span className="relative inline-flex">
                <ShoppingCart className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                {itemCount > 0 && (
                  <span aria-hidden="true" className="absolute -right-2 -top-2 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground ring-2 ring-card">
                    {itemCount > 99 ? '99+' : fmt.number(itemCount)}
                  </span>
                )}
              </span>
              {t('nav.cart')}
            </Link>
          </div>
        </div>

        {/* Phone: full-width search row under the logo row */}
        <div className="container pb-2.5 md:hidden">
          <InstantSearch
            value={searchQuery}
            onChange={setSearchQuery}
            onSubmit={submitSearch}
            onClose={() => {}}
            inputId="mobile-search"
            placeholder={t('search.placeholder')}
          />
        </div>
      </div>

      {/* Category row */}
      <nav className="hidden border-b border-border md:block" aria-label={t('nav.main')}>
        <div className="container flex h-11 items-center gap-5 overflow-x-auto scrollbar-hide">
          <NavLink to="/shop" end className={catLink} aria-current={onShop && !activeCat && !location.search ? 'page' : undefined}>
            {t('nav.shop')}
          </NavLink>
          {menuCategories.map((c) => (
            <Link
              key={c.slug}
              to={`/shop?cat=${encodeURIComponent(c.slug)}`}
              className={catLink}
              aria-current={onShop && activeCat === c.slug ? 'page' : undefined}
            >
              {c.name}
            </Link>
          ))}
        </div>
      </nav>
    </header>
  );
}
