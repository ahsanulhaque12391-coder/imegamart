import { Link, useLocation } from 'react-router-dom';
import { Home, Store, ShoppingCart, Menu, User } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { useMobileMenu } from '@/contexts/MobileMenuContext';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';

/** Routes with their own sticky action bar — the dock steps aside there. */
const HIDDEN_ON = ['/checkout'];

const tabClass = 'relative flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors';

/** Floating white dock with a raised red cart button in the middle (reference-mobile.png). */
export default function MobileBottomNav() {
  const location = useLocation();
  const { itemCount } = useCart();
  const { open: openMenu } = useMobileMenu();
  const { t } = useI18n();
  const fmt = useFormat();
  const { customer } = useCustomerAuth();

  if (HIDDEN_ON.some((p) => location.pathname.startsWith(p))) return null;

  const isActive = (href: string) => (href === '/' ? location.pathname === '/' : location.pathname.startsWith(href));
  const tab = (label: string, href: string, Icon: typeof Home) => {
    const active = isActive(href);
    return (
      <Link key={href} to={href} aria-current={active ? 'page' : undefined} className={`${tabClass} ${active ? 'text-brand-ink' : 'text-muted-foreground hover:text-foreground'}`}>
        <Icon className="h-[22px] w-[22px]" strokeWidth={active ? 2 : 1.75} aria-hidden="true" />
        <span className="leading-none">{label}</span>
      </Link>
    );
  };
  const cartActive = isActive('/cart');

  return (
    <nav
      className="fixed inset-x-4 bottom-[calc(12px+env(safe-area-inset-bottom))] z-40 rounded-card border border-border bg-card shadow-overlay md:hidden"
      aria-label={t('nav.mobile')}
    >
      <div className="mx-auto flex h-16 max-w-md items-stretch">
        {tab(t('nav.home'), '/', Home)}
        {tab(t('nav.shop'), '/shop', Store)}
        <div className="relative flex flex-1 justify-center">
          <Link
            to="/cart"
            aria-current={cartActive ? 'page' : undefined}
            className="absolute -top-5 inline-flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-overlay ring-4 ring-card transition-transform active:scale-95"
          >
            <ShoppingCart className="h-6 w-6" strokeWidth={2} aria-hidden="true" />
            <span className="sr-only">
              {t('nav.cart')}
              {itemCount > 0 && `, ${t('cart.items', { count: fmt.number(itemCount) })}`}
            </span>
            {itemCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-foreground px-1 text-[11px] font-bold leading-none text-background ring-2 ring-card" aria-hidden="true">
                {itemCount > 99 ? '99+' : fmt.number(itemCount)}
              </span>
            )}
          </Link>
        </div>
        {tab(customer ? t('nav.profile') : t('nav.login'), customer ? '/profile' : '/login', User)}
        <button type="button" onClick={openMenu} className={`${tabClass} text-muted-foreground hover:text-foreground`} aria-haspopup="dialog">
          <Menu className="h-[22px] w-[22px]" strokeWidth={1.75} aria-hidden="true" />
          <span className="leading-none">{t('nav.menu')}</span>
        </button>
      </div>
    </nav>
  );
}
