import { Link, useLocation } from 'react-router-dom';
import { Home, Store, ShoppingCart, Menu, User } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { useMobileMenu } from '@/contexts/MobileMenuContext';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';

/** Routes with their own sticky action bar — the tab bar steps aside there. */
const HIDDEN_ON = ['/checkout'];

const tabClass = 'relative flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-1 transition-colors';

/** Floating icon bar with a raised cart button in the middle. */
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
      <Link key={href} to={href} aria-current={active ? 'page' : undefined} className={`${tabClass} ${active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}`}>
        <Icon className="h-[22px] w-[22px]" strokeWidth={active ? 2.25 : 1.75} aria-hidden="true" />
        <span className="sr-only">{label}</span>
        <span className={`h-1 w-1 rounded-full ${active ? 'bg-primary' : 'bg-transparent'}`} aria-hidden="true" />
      </Link>
    );
  };
  const cartActive = isActive('/cart');

  return (
    <nav
      className="fixed inset-x-3 bottom-[max(env(safe-area-inset-bottom),12px)] z-40 rounded-2xl border border-border bg-background/95 shadow-[0_8px_30px_rgba(0,0,0,0.12)] backdrop-blur md:hidden"
      aria-label={t('nav.mobile')}
    >
      <div className="mx-auto flex h-16 max-w-md items-stretch">
        {tab(t('nav.home'), '/', Home)}
        {tab(t('nav.shop'), '/shop', Store)}
        <div className="relative flex flex-1 justify-center">
          <Link
            to="/cart"
            aria-current={cartActive ? 'page' : undefined}
            className="absolute -top-6 inline-flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-4 ring-background transition-transform active:scale-95"
          >
            <ShoppingCart className="h-6 w-6" strokeWidth={2} aria-hidden="true" />
            <span className="sr-only">
              {t('nav.cart')}
              {itemCount > 0 && `, ${t('cart.items', { count: fmt.number(itemCount) })}`}
            </span>
            {itemCount > 0 && (
              <span className="absolute -right-1 -top-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-foreground px-1 text-[11px] font-bold leading-none text-background ring-2 ring-background" aria-hidden="true">
                {itemCount > 99 ? '99+' : fmt.number(itemCount)}
              </span>
            )}
          </Link>
        </div>
        {tab(customer ? t('nav.profile') : t('nav.login'), customer ? '/profile' : '/login', User)}
        <button type="button" onClick={openMenu} className={`${tabClass} text-muted-foreground hover:text-foreground`} aria-haspopup="dialog">
          <Menu className="h-[22px] w-[22px]" strokeWidth={1.75} aria-hidden="true" />
          <span className="sr-only">{t('nav.menu')}</span>
          <span className="h-1 w-1" aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
