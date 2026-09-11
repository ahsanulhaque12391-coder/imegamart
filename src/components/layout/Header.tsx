import { useState, useEffect, useRef, useMemo } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Search, ShoppingCart, Menu, X, User, ChevronDown } from 'lucide-react';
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
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const iconBtn = 'relative inline-flex h-11 w-11 items-center justify-center rounded-lg text-foreground transition-colors hover:bg-secondary';
const navLink = 'inline-flex h-11 items-center gap-1 rounded-lg px-3 text-[15px] font-medium text-foreground transition-colors hover:bg-secondary';

export default function Header() {
  const [searchOpen, setSearchOpen] = useState(false);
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
  const { lang, setLang, t } = useI18n();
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

  useEffect(() => { closeMenu(); setSearchOpen(false); }, [location.pathname, location.search, closeMenu]);

  const submitSearch = () => {
    const q = searchQuery.trim();
    if (!q) return;
    navigate(`/shop?search=${encodeURIComponent(q)}`);
    setSearchQuery('');
    setSearchOpen(false);
  };

  const cartLabel = itemCount > 0 ? t('nav.cartWithCount', { count: fmt.number(itemCount) }) : t('nav.cart');
  const langButton = (
    <button
      type="button"
      onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}
      className="inline-flex h-11 min-w-11 items-center justify-center rounded-lg px-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-secondary"
      aria-label={t('lang.switchLabel')}
      lang={lang === 'bn' ? 'en' : 'bn'}
    >
      {t('lang.switch')}
    </button>
  );

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background" role="banner">
      <div className="container flex h-16 items-center gap-2 md:h-[72px] md:gap-4">
        {/* Tablet menu (phones use the bottom navigation) */}
        <button type="button" onClick={openMenu} className={`${iconBtn} -ml-2 hidden md:inline-flex lg:hidden`} aria-label={t('menu.open')}>
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>

        <Link to="/" className="flex shrink-0 items-center rounded-lg py-1" aria-label={`${settings.siteName} — ${t('nav.home')}`}>
          <SiteLogo variant="header" alt={settings.siteName} />
        </Link>

        <nav className="ml-2 hidden items-center gap-0.5 lg:flex" aria-label={t('nav.main')}>
          <NavLink to="/shop" end className={({ isActive }) => `${navLink} ${isActive && !location.search ? 'text-primary' : ''}`}>
            {t('nav.shop')}
          </NavLink>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger className={`${navLink} data-[state=open]:bg-secondary`}>
              {t('nav.categories')}
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64 rounded-xl p-1.5">
              {menuCategories.map((c) => (
                <DropdownMenuItem key={c.slug} asChild className="min-h-11 cursor-pointer rounded-lg px-3 text-[15px]">
                  <Link to={`/shop?cat=${encodeURIComponent(c.slug)}`}>{c.name}</Link>
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem asChild className="min-h-11 cursor-pointer rounded-lg px-3 text-[15px] font-semibold">
                <Link to="/shop">{t('nav.allCategories')}</Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <NavLink to="/track-order" className={({ isActive }) => `${navLink} ${isActive ? 'text-primary' : ''}`}>
            {t('nav.trackOrder')}
          </NavLink>
        </nav>

        <InstantSearch
          value={searchQuery}
          onChange={setSearchQuery}
          onSubmit={submitSearch}
          onClose={() => {}}
          inputId="header-search"
          placeholder={t('search.placeholder')}
          className="mx-auto hidden w-full max-w-xl flex-1 md:block"
        />

        <div className="ml-auto flex items-center gap-0.5 md:ml-0">
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            className={`${iconBtn} md:hidden`}
            aria-label={searchOpen ? t('search.close') : t('search.open')}
            aria-expanded={searchOpen}
            aria-controls="mobile-search-panel"
          >
            {searchOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Search className="h-5 w-5" aria-hidden="true" />}
          </button>
          <span className="hidden md:inline-flex">{langButton}</span>
          <Link
            to={customer ? '/profile' : '/login'}
            className={`${iconBtn} hidden md:inline-flex`}
            aria-label={customer ? t('nav.profile') : t('nav.login')}
          >
            <User className="h-5 w-5" aria-hidden="true" />
            {customer && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-success ring-2 ring-background" aria-hidden="true" />}
          </Link>
          <Link ref={cartLinkRef} data-cart-target to="/cart" className={iconBtn} aria-label={cartLabel}>
            <ShoppingCart className="h-5 w-5" aria-hidden="true" />
            {itemCount > 0 && (
              <span
                ref={cartCountRef}
                aria-hidden="true"
                className="absolute right-0.5 top-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-bold text-primary-foreground ring-2 ring-background"
              >
                {itemCount > 99 ? '99+' : fmt.number(itemCount)}
              </span>
            )}
          </Link>
        </div>
      </div>

      {/* Phone search panel */}
      {searchOpen && (
        <div id="mobile-search-panel" className="border-t border-border bg-background px-4 pb-3 pt-3 md:hidden">
          <InstantSearch
            value={searchQuery}
            onChange={setSearchQuery}
            onSubmit={submitSearch}
            onClose={() => setSearchOpen(false)}
            inputId="mobile-search"
            placeholder={t('search.placeholder')}
            autoFocus
          />
        </div>
      )}
    </header>
  );
}
