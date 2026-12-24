import { lazy, Suspense, useState, useEffect, useRef, useMemo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ShoppingCart, Menu, User, Search, Heart, Flame, Phone, PackageSearch, CircleHelp, ChevronDown, LayoutGrid } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { useMobileMenu } from '@/contexts/MobileMenuContext';
import { useCategories } from '@/hooks/useCategories';
import { categoryTree } from '@/lib/categoryTree';
import { useProducts } from '@/hooks/useProducts';
import { useSiteSettings } from '@/lib/siteSettings';
import { useContactInfo } from '@/hooks/useSettings';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { afterPaint } from '@/lib/afterPaint';
import { categoryPath } from '@/lib/storeLinks';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import SiteLogo from '@/components/layout/SiteLogo';
// Instant search loads on first focus; the plain input is pixel-identical until then.
const InstantSearch = lazy(() => import('@/components/search/InstantSearch'));

/**
 * Storefront header, structured to the reference layout the owner chose:
 * utility bar (36px, desktop) → white main row (56px phone / 66px desktop:
 * burger · centred logo · search · Hot Offer · Wishlist · Sign in · Cart)
 * → category row (54px, desktop) → floating pill header on scroll.
 * Phone: burger left (drawer opens from the left), logo centred, search and
 * cart icons right; tapping search opens the pill search row under the header.
 */
function SearchSlot(props: {
  value: string; onChange: (v: string) => void; onSubmit: () => void;
  inputId: string; placeholder: string; className?: string; shape?: 'bar' | 'pill';
}) {
  const [active, setActive] = useState(false);
  const shape = props.shape ?? 'bar';
  if (active) {
    return (
      <Suspense fallback={<div className={`${shape === 'pill' ? 'h-11' : 'h-10'} ${props.className || ''}`} aria-hidden="true" />}>
        <InstantSearch {...props} shape={shape} onClose={() => {}} autoFocus />
      </Suspense>
    );
  }
  if (shape === 'pill') {
    return (
      <form className={`relative ${props.className || ''}`} onSubmit={(e) => { e.preventDefault(); props.onSubmit(); }}>
        <label htmlFor={props.inputId} className="sr-only">{props.placeholder}</label>
        <div className="flex items-center overflow-hidden rounded-full border border-gray-200 bg-gray-50 pr-1 transition-all focus-within:border-primary focus-within:bg-white">
          <input id={props.inputId} type="search" value={props.value} onChange={(e) => props.onChange(e.target.value)}
            onFocus={() => setActive(true)} placeholder={props.placeholder}
            className="h-11 min-w-0 flex-1 border-none bg-transparent px-4 text-base text-gray-800 outline-none placeholder:text-gray-400 focus:ring-0 [&::-webkit-search-cancel-button]:hidden" />
          <button type="submit" aria-label={props.placeholder} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary text-white">
            <Search className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        </div>
      </form>
    );
  }
  return (
    <form className={`relative ${props.className || ''}`} onSubmit={(e) => { e.preventDefault(); props.onSubmit(); }}>
      <label htmlFor={props.inputId} className="sr-only">{props.placeholder}</label>
      <div className="flex h-10 w-full items-center rounded-lg border border-gray-200 bg-gray-50/90 pl-3.5 pr-1 transition-all focus-within:border-primary focus-within:bg-white focus-within:ring-2 focus-within:ring-primary/15">
        <input id={props.inputId} type="search" value={props.value} onChange={(e) => props.onChange(e.target.value)}
          onFocus={() => setActive(true)} placeholder={props.placeholder}
          className="h-full min-w-0 flex-1 border-none bg-transparent text-sm text-gray-800 outline-none placeholder:text-gray-400 focus:ring-0 [&::-webkit-search-cancel-button]:hidden" />
        <button type="submit" aria-label={props.placeholder} className="grid h-8 shrink-0 place-items-center rounded-[6px] bg-primary px-3.5 text-white transition hover:brightness-95">
          <Search className="h-[17px] w-[17px]" aria-hidden="true" />
        </button>
      </div>
    </form>
  );
}

export default function Header() {
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [pill, setPill] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [catOpen, setCatOpen] = useState(false);
  const { itemCount } = useCart();
  const cartLinkRef = useRef<HTMLAnchorElement>(null);
  const cartCountRef = useRef<HTMLSpanElement>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const settings = useSiteSettings();
  const { data: contact } = useContactInfo();
  const { open: openMenu, close: closeMenu } = useMobileMenu();
  const { data: categories = [] } = useCategories();
  const { data: products } = useProducts();
  const { t } = useI18n();
  const fmt = useFormat();
  const { customer } = useCustomerAuth();

  const menuCategories = useMemo(() => categoryTree(categories, products), [categories, products]);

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

  useEffect(() => { closeMenu(); setMobileSearchOpen(false); setCatOpen(false); }, [location.pathname, location.search, closeMenu]);

  // Floating pill header appears once the main header has scrolled away. It is drawn, out of sight, at the
  // first scroll. Where the page stands is asked after the first drawing: asked in the middle of it, the
  // browser lays the whole page out on the spot to answer.
  useEffect(() => {
    const onScroll = () => {
      if (window.scrollY > 0) setPill(true);
      setScrolled(window.scrollY > 220);
    };
    const callOff = afterPaint(onScroll);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { callOff(); window.removeEventListener('scroll', onScroll); };
  }, []);

  const submitSearch = () => {
    const q = searchQuery.trim();
    if (!q) return;
    navigate(`/shop?search=${encodeURIComponent(q)}`);
    setSearchQuery('');
    setMobileSearchOpen(false);
  };

  const here = location.pathname.toLowerCase();
  const isOpen = (slug: string) => here === categoryPath(slug).toLowerCase();
  const cartLabel = itemCount > 0 ? t('nav.cartWithCount', { count: fmt.number(itemCount) }) : t('nav.cart');
  const phone = contact?.phone?.trim();

  const badge = (ref?: React.RefObject<HTMLSpanElement>) => itemCount > 0 && (
    <span ref={ref} aria-hidden="true"
      className="absolute -right-2 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-primary px-1 text-[11px] font-bold text-white ring-2 ring-white">
      {itemCount > 99 ? '99+' : fmt.number(itemCount)}
    </span>
  );

  /** Icon over 11px label, desktop main row. */
  const stackAction = 'hidden flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1 text-gray-700 transition-colors hover:text-primary md:flex';
  const iconBtn = 'p-2 text-gray-700';

  const mainRow = (floating: boolean) => (
    <div className={`flex items-center gap-3 md:gap-5 lg:gap-6 ${floating ? 'h-14 md:h-[58px]' : 'h-14 md:h-[66px]'}`}>
      <button type="button" onClick={openMenu} className={`-ml-2 md:hidden ${iconBtn}`} aria-label={t('menu.open')} aria-haspopup="dialog">
        <Menu className="h-6 w-6" strokeWidth={1.8} aria-hidden="true" />
      </button>

      <Link to="/" className="flex min-w-0 flex-1 shrink-0 items-center justify-center md:flex-none md:justify-start"
        aria-label={`${settings.siteName} — ${t('nav.home')}`}>
        <SiteLogo variant="header" alt={settings.siteName} className="max-w-[136px] object-contain" />
      </Link>

      <SearchSlot value={searchQuery} onChange={setSearchQuery} onSubmit={submitSearch}
        inputId={floating ? 'floating-search' : 'header-search'} placeholder={t('search.placeholder')}
        className="hidden min-w-0 flex-1 md:block" />

      <div className="flex shrink-0 items-center gap-1.5 lg:gap-2.5">
        <button type="button" onClick={() => setMobileSearchOpen((v) => !v)} className={`md:hidden ${iconBtn}`}
          aria-label={t('search.open')} aria-expanded={mobileSearchOpen}>
          <Search className="h-6 w-6" strokeWidth={1.8} aria-hidden="true" />
        </button>
        {settings.hotOffer.enabled && <Link to={settings.hotOffer.link}
          className={`mr-1 hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-gradient-to-r from-[#a8131e] to-primary font-bold tracking-tight text-white shadow-[0_6px_16px_-4px_rgba(215,26,40,.45)] transition-all duration-200 hover:-translate-y-[0.5px] hover:brightness-105 md:inline-flex ${floating ? 'h-9 px-3 text-xs' : 'h-10 px-4 text-[13px]'}`}>
          <Flame className={floating ? 'h-[18px] w-[18px]' : 'h-[22px] w-[22px]'} aria-hidden="true" />
          {settings.hotOffer.label.trim() || t('nav.hotOffer')}
        </Link>}
        <Link to="/wishlist" className={stackAction} aria-label={t('nav.wishlist')}>
          <Heart className="h-6 w-6" strokeWidth={1.7} aria-hidden="true" />
          <span className="text-[11px] font-medium">{t('nav.wishlist')}</span>
        </Link>
        <Link to={customer ? '/profile' : '/login'} className={stackAction} aria-label={customer ? t('nav.account') : t('nav.signIn')}>
          <span className="relative">
            <User className="h-6 w-6" strokeWidth={1.7} aria-hidden="true" />
            {customer && <span className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-success ring-2 ring-white" aria-hidden="true" />}
          </span>
          <span className="text-[11px] font-medium">{customer ? t('nav.account') : t('nav.signIn')}</span>
        </Link>
        <Link ref={floating ? undefined : cartLinkRef} data-cart-target to="/cart" aria-label={cartLabel}
          className={`relative flex items-center rounded-xl p-2 text-gray-700 transition-colors hover:text-primary md:flex-col md:justify-center md:gap-1 md:px-2.5 md:py-1.5 ${floating ? 'md:h-10 md:w-10 md:rounded-full md:p-0' : ''}`}>
          <span className="relative">
            <ShoppingCart className={`h-6 w-6 ${floating ? 'md:h-[22px] md:w-[22px]' : ''}`} strokeWidth={1.7} aria-hidden="true" />
            {badge(floating ? undefined : cartCountRef)}
          </span>
          {!floating && <span className="hidden text-[11px] font-medium md:block">{t('nav.cart')}</span>}
        </Link>
      </div>
    </div>
  );

  const mobileSearchRow = (id: string) => mobileSearchOpen && (
    <div className="border-t border-gray-100 bg-white px-4 py-3 shadow-sm md:hidden">
      <SearchSlot shape="pill" value={searchQuery} onChange={setSearchQuery} onSubmit={submitSearch}
        inputId={id} placeholder={t('search.placeholder')} />
    </div>
  );

  return (
    <>
      {/* Utility bar */}
      <aside aria-label={t('nav.help')} className="hidden border-b border-[#eef0f2] bg-[#f8f9fa] text-xs text-gray-600 md:block">
        <div className="mx-auto flex h-9 max-w-7xl items-center gap-6 px-4 sm:px-6 lg:px-8">
          {/* The thank-you page is English throughout (owner's decision). */}
          <span className="min-w-0 truncate font-medium">{t(location.pathname === '/order-confirmed' ? 'topbar.textEnglish' : 'topbar.text')}</span>
          <div className="ml-auto flex shrink-0 items-center gap-5 opacity-90">
            {phone && (
              <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1.5 hover:opacity-100 hover:underline hover:underline-offset-2">
                <Phone className="h-4 w-4" aria-hidden="true" />{phone}
              </a>
            )}
            <Link to="/track-order" className="inline-flex items-center gap-1.5 hover:underline hover:underline-offset-2">
              <PackageSearch className="h-4 w-4" aria-hidden="true" />{t('nav.trackOrder')}
            </Link>
            <Link to="/faq" className="inline-flex items-center gap-1.5 hover:underline hover:underline-offset-2">
              <CircleHelp className="h-4 w-4" aria-hidden="true" />{t('nav.help')}
            </Link>
          </div>
        </div>
      </aside>

      {/* Floating pill header on scroll */}
      {pill && (
        <div role="region" aria-label={settings.siteName} aria-hidden={!scrolled}
          className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] sm:top-3.5 ${scrolled ? 'visible translate-y-0 opacity-100' : 'invisible pointer-events-none -translate-y-full opacity-0'}`}>
          <div className="mx-auto max-w-7xl px-0 sm:px-4 lg:px-8">
            <div className="border-b border-gray-200/60 bg-white/95 px-4 shadow-[0_12px_40px_rgba(0,0,0,0.08),0_1px_3px_rgba(0,0,0,0.04)] backdrop-blur-2xl sm:rounded-full sm:border sm:border-white/80 sm:bg-white/85 sm:border-b-white/80 md:px-6">
              {mainRow(true)}
            </div>
          </div>
          {mobileSearchRow('floating-mobile-search')}
        </div>
      )}

      {/* Main header */}
      <header className="relative z-40 border-b border-gray-100 bg-white px-4 sm:px-6 lg:px-8" role="banner">
        <div className="mx-auto max-w-7xl">{mainRow(false)}</div>
        {mobileSearchOpen && (
          <div className="-mx-4 border-t border-gray-100 bg-white px-4 py-3 shadow-sm sm:-mx-6 md:hidden">
            <SearchSlot shape="pill" value={searchQuery} onChange={setSearchQuery} onSubmit={submitSearch}
              inputId="mobile-search" placeholder={t('search.placeholder')} />
          </div>
        )}
      </header>

      {/* Category row */}
      <nav className="relative z-30 hidden border-b border-gray-100 bg-white md:block" aria-label={t('nav.main')}>
        <div className="mx-auto flex min-h-[54px] max-w-7xl items-center gap-2 px-4 sm:px-6 lg:px-8">
          <div className="relative shrink-0" onMouseEnter={() => setCatOpen(true)} onMouseLeave={() => setCatOpen(false)}>
            <button type="button" onClick={() => setCatOpen((v) => !v)} aria-expanded={catOpen} aria-haspopup="true"
              className="flex h-10 select-none items-center gap-2 rounded-xl bg-primary/10 pl-3 pr-3.5 text-[13px] font-semibold text-brand-ink transition-colors hover:bg-primary/15">
              <LayoutGrid className="h-[18px] w-[18px]" aria-hidden="true" />
              {t('nav.allCategories')}
              <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${catOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {catOpen && (
              <div className="absolute left-0 top-full z-[100] min-w-[270px] pt-2">
                <div className="rounded-2xl border border-gray-100 bg-white p-2 shadow-[0_20px_50px_-12px_rgba(15,23,42,0.25)]">
                  {menuCategories.length === 0 && <p className="px-4 py-3 text-xs text-gray-500">{t('nav.categories')}</p>}
                  {menuCategories.map((c) => (
                    <div key={c.slug} className="group/sub relative">
                      <Link to={categoryPath(c.slug)}
                        className="flex items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-[13px] font-medium text-gray-700 transition-colors hover:bg-gray-50 hover:text-primary">
                        <span className="flex min-w-0 items-center gap-3">
                          <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-lg border border-gray-100 bg-gray-50 text-gray-600">
                            <LayoutGrid className="h-[18px] w-[18px]" aria-hidden="true" />
                          </span>
                          <span className="truncate">{c.name}</span>
                        </span>
                        {c.children.length > 0 && <ChevronDown className="h-3.5 w-3.5 -rotate-90 text-gray-400" aria-hidden="true" />}
                      </Link>
                      {c.children.length > 0 && (
                        <div className="absolute left-full top-0 z-[101] hidden min-w-[220px] pl-2 group-hover/sub:block">
                          <div className="rounded-2xl border border-gray-100 bg-white p-1.5 shadow-2xl">
                            {c.children.map((k) => (
                              <Link key={k.slug} to={categoryPath(k.slug)}
                                className="block rounded-lg px-3 py-2 text-[13px] font-medium text-gray-600 transition-colors hover:bg-gray-50 hover:text-primary">
                                {k.name}
                              </Link>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <span className="mx-2 h-5 w-px shrink-0 bg-gray-200" aria-hidden="true" />
          <div className="flex min-w-0 items-center overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <Link to="/shop" aria-current={here === '/shop' ? 'page' : undefined}
              className={`whitespace-nowrap rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors hover:bg-black/5 hover:text-primary ${here === '/shop' ? 'text-primary' : 'text-gray-700'}`}>
              {t('nav.shop')}
            </Link>
            {menuCategories.map((c) => {
              const active = isOpen(c.slug) || c.children.some((k) => isOpen(k.slug));
              return (
                <Link key={c.slug} to={categoryPath(c.slug)} aria-current={active ? 'page' : undefined}
                  className={`whitespace-nowrap rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors hover:bg-black/5 hover:text-primary ${active ? 'text-primary' : 'text-gray-700'}`}>
                  {c.name}
                </Link>
              );
            })}
          </div>
        </div>
      </nav>
    </>
  );
}
