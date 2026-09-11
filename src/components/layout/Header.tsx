import { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Search, ShoppingCart, Menu, X, Globe, User, Truck } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { useMobileMenu } from '@/contexts/MobileMenuContext';
import { useCategories } from '@/hooks/useCategories';
import { useSiteSettings } from '@/lib/siteSettings';
import { useI18n } from '@/lib/i18n';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import InstantSearch from '@/components/search/InstantSearch';
import SiteLogo from '@/components/layout/SiteLogo';

export default function Header() {
  const [scrolled, setScrolled] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const { itemCount } = useCart();
  const cartLinkRef = useRef<HTMLAnchorElement>(null);
  const cartCountRef = useRef<HTMLSpanElement>(null);

  // Listen for fly-to-cart bump events: bounce icon + pop the count badge.
  useEffect(() => {
    const handler = () => {
      const el = cartLinkRef.current;
      const badge = cartCountRef.current;
      if (el) {
        el.classList.remove('cart-bump');
        void el.offsetWidth; // restart animation on rapid triggers
        el.classList.add('cart-bump');
      }
      if (badge) {
        badge.classList.remove('cart-count-pop');
        void badge.offsetWidth;
        badge.classList.add('cart-count-pop');
      }
      const t = window.setTimeout(() => {
        el?.classList.remove('cart-bump');
        badge?.classList.remove('cart-count-pop');
      }, 850);
      return () => window.clearTimeout(t);
    };
    window.addEventListener('cart:bump', handler);
    return () => window.removeEventListener('cart:bump', handler);
  }, []);
  const location = useLocation();
  const navigate = useNavigate();
  const settings = useSiteSettings();
  const { open: openMenu, close: closeMenu } = useMobileMenu();
  const { data: categories = [] } = useCategories();
  const { lang, setLang, t } = useI18n();
  const { customer } = useCustomerAuth();

  const navLinks = [
    { label: t('nav.home'), href: '/' },
    { label: t('nav.shop'), href: '/shop' },
    { label: t('nav.contact'), href: '/contact' },
  ];

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 10);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => { closeMenu(); setSearchOpen(false); }, [location, closeMenu]);

  return (
    <header
      className={`sticky top-0 z-50 border-b transition-all duration-500 ${
        scrolled
          ? 'bg-background/80 backdrop-blur-md border-border/40 shadow-sm'
          : 'bg-background/95 backdrop-blur-md border-border/20'
      }`}
      role="banner"
    >
      <div className="container flex min-h-[64px] items-center gap-2 py-1.5 md:min-h-[72px] md:py-2 md:justify-between">
        {/* Left actions — mobile */}
        <div className="flex items-center gap-0.5 order-1 z-10 md:hidden">
          <button
            onClick={() => setSearchOpen(!searchOpen)}
            className={`p-2.5 rounded-full transition-all duration-500 ${searchOpen ? 'bg-primary/10 text-primary' : 'hover:bg-secondary/60'}`}
            aria-label={searchOpen ? t('search.close') : t('search.open')}
            aria-expanded={searchOpen}
          >
            {searchOpen ? <X className="w-5 h-5" /> : <Search className="w-5 h-5" />}
          </button>
          <button
            onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}
            className="p-2 rounded-full hover:bg-secondary/60 transition-all duration-500 text-xs font-bold text-muted-foreground hover:text-primary"
            aria-label={lang === 'bn' ? 'Switch to English' : 'বাংলায় পড়ুন'}
          >
            <Globe className="w-4 h-4" />
          </button>
        </div>

        {/* Logo */}
        <Link
          to="/"
          className="order-2 flex min-w-0 flex-1 items-center justify-center gap-2.5 shrink-0 md:flex-none md:justify-start"
          aria-label={`${settings.siteName} ${t('nav.home')}`}
        >
          <SiteLogo
            alt={settings.siteName}
            className="h-auto w-auto max-h-9 md:max-h-10 max-w-[160px] md:max-w-[200px] object-contain"
            loading="eager"
            fetchPriority="high"
          />
        </Link>

        {/* Desktop Nav */}
        <nav className="hidden md:flex items-center gap-1" aria-label="প্রধান নেভিগেশন">
          {navLinks.map(l => (
            <Link
              key={l.href}
              to={l.href}
              className={`px-5 py-2.5 text-[13px] font-medium rounded-full transition-all duration-500 ${
                location.pathname === l.href
                  ? 'text-primary bg-primary/8'
                  : 'text-muted-foreground hover:text-foreground hover:bg-secondary/50'
              }`}
              aria-current={location.pathname === l.href ? 'page' : undefined}
            >
              {l.label}
            </Link>
          ))}
          <Link
            to="/track-order"
            className={`px-5 py-2.5 text-[13px] font-medium rounded-full transition-all duration-500 flex items-center gap-1.5 ${
              location.pathname === '/track-order'
                ? 'text-primary bg-primary/8'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary/50'
            }`}
          >
            <Truck className="w-3.5 h-3.5" />
            {t('track.breadcrumb')}
          </Link>
          <div className="relative group">
            <button className="px-5 py-2.5 text-[13px] font-medium text-muted-foreground hover:text-foreground hover:bg-secondary/50 rounded-full transition-all duration-500" aria-haspopup="true">
              {t('nav.categories')}
            </button>
            <div className="absolute top-full left-0 pt-4 opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-500 ease-out translate-y-3 group-hover:translate-y-0" role="menu">
              <div className="bg-background/80 backdrop-blur-2xl backdrop-saturate-[1.8] border border-border/20 rounded-2xl shadow-[0_20px_60px_-15px_hsl(0_0%_0%/0.1),0_4px_16px_-4px_hsl(0_0%_0%/0.05)] p-2.5 min-w-[240px]">
                {categories.map(c => (
                  <Link
                    key={c.slug}
                    to={`/shop?cat=${c.slug}`}
                    className="block px-4 py-3 text-[13px] rounded-xl hover:bg-secondary/50 transition-all duration-300"
                    role="menuitem"
                  >
                    {c.name}
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </nav>

        {/* Desktop Search */}
        <InstantSearch
          value={searchQuery}
          onChange={setSearchQuery}
          onSubmit={() => { const q = searchQuery.trim(); if (q) { navigate(`/shop?search=${encodeURIComponent(q)}`); setSearchQuery(''); } }}
          onClose={() => {}}
          inputId="desktop-search"
          placeholder={t('search.placeholder')}
          className="flex-1 max-w-xs hidden md:block"
        />

        {/* Desktop lang */}
        <button
          onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}
          className="hidden md:flex p-2.5 rounded-full hover:bg-secondary/50 transition-all duration-500 text-xs font-semibold text-muted-foreground hover:text-primary items-center gap-1.5"
          aria-label={lang === 'bn' ? 'Switch to English' : 'বাংলায় পড়ুন'}
        >
          <Globe className="w-4 h-4" />
          <span>{t('lang.switch')}</span>
        </button>

        {/* Right actions */}
        <div className="flex items-center gap-0.5 order-3 z-10">
          <Link
            to={customer ? '/profile' : '/login'}
            className="relative p-2.5 rounded-full hover:bg-secondary/50 transition-all duration-500 hidden md:flex"
            aria-label={customer ? 'প্রোফাইল' : 'লগইন'}
          >
            <User className="w-5 h-5" />
            {customer && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-success rounded-full ring-2 ring-background" />
            )}
          </Link>
          <Link
            ref={cartLinkRef}
            data-cart-target
            to="/cart"
            className="relative p-2.5 rounded-full hover:bg-secondary/50 transition-all duration-500"
            aria-label={`${t('nav.cart')}${itemCount > 0 ? ` (${itemCount})` : ''}`}
          >
            <ShoppingCart className="w-5 h-5" />
            {itemCount > 0 && (
              <span ref={cartCountRef} className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 bg-primary text-primary-foreground text-[9px] font-bold rounded-full flex items-center justify-center animate-bounce-in ring-2 ring-background" aria-hidden="true">
                {itemCount}
              </span>
            )}
          </Link>
          <button onClick={openMenu} className="md:hidden p-2.5 rounded-full hover:bg-secondary/50 transition-all duration-500" aria-label={t('menu.open')}>
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Mobile search */}
      <div className={`md:hidden overflow-hidden transition-all duration-500 ease-out ${searchOpen ? 'max-h-20 border-t border-border/15' : 'max-h-0'}`}>
        <div className="p-3">
          <InstantSearch
            value={searchQuery}
            onChange={setSearchQuery}
            onSubmit={() => { const q = searchQuery.trim(); if (q) { navigate(`/shop?search=${encodeURIComponent(q)}`); setSearchQuery(''); setSearchOpen(false); } }}
            onClose={() => setSearchOpen(false)}
            inputId="mobile-search"
            placeholder={t('search.placeholder')}
            autoFocus={searchOpen}
          />
        </div>
      </div>
    </header>
  );
}
