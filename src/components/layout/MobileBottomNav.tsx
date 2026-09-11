import { Link, useLocation } from 'react-router-dom';
import { Home, Store, ShoppingCart, Menu, User } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { useMobileMenu } from '@/contexts/MobileMenuContext';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';

/** Routes with their own sticky action bar — the tab bar steps aside there. */
const HIDDEN_ON = ['/checkout'];

const tabClass = 'relative flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-1 text-xs font-medium transition-colors';

export default function MobileBottomNav() {
  const location = useLocation();
  const { itemCount } = useCart();
  const { open: openMenu } = useMobileMenu();
  const { t } = useI18n();
  const fmt = useFormat();
  const { customer } = useCustomerAuth();

  if (HIDDEN_ON.some((p) => location.pathname.startsWith(p))) return null;

  const tabs = [
    { label: t('nav.home'), href: '/', icon: Home },
    { label: t('nav.shop'), href: '/shop', icon: Store },
    { label: t('nav.cart'), href: '/cart', icon: ShoppingCart, badge: itemCount },
    { label: customer ? t('nav.profile') : t('nav.login'), href: customer ? '/profile' : '/login', icon: User },
  ];

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background md:hidden" aria-label={t('nav.mobile')}>
      <div className="mx-auto flex h-16 max-w-md items-stretch">
        {tabs.map((tab) => {
          const active = tab.href === '/' ? location.pathname === '/' : location.pathname.startsWith(tab.href);
          return (
            <Link
              key={tab.href}
              to={tab.href}
              aria-current={active ? 'page' : undefined}
              className={`${tabClass} ${active ? 'text-primary' : 'text-muted-foreground'}`}
            >
              <span className="relative">
                <tab.icon className="h-[22px] w-[22px]" strokeWidth={active ? 2.25 : 1.75} aria-hidden="true" />
                {!!tab.badge && tab.badge > 0 && (
                  <span className="absolute -right-2.5 -top-1.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold leading-none text-primary-foreground ring-2 ring-background">
                    {tab.badge > 99 ? '99+' : fmt.number(tab.badge)}
                  </span>
                )}
              </span>
              <span className="max-w-full truncate px-1">
                {tab.label}
                {!!tab.badge && tab.badge > 0 && <span className="sr-only">, {t('cart.items', { count: fmt.number(tab.badge) })}</span>}
              </span>
            </Link>
          );
        })}
        <button type="button" onClick={openMenu} className={`${tabClass} text-muted-foreground`} aria-haspopup="dialog">
          <Menu className="h-[22px] w-[22px]" strokeWidth={1.75} aria-hidden="true" />
          <span>{t('nav.menu')}</span>
        </button>
      </div>
      <div className="h-[env(safe-area-inset-bottom)]" />
    </nav>
  );
}
