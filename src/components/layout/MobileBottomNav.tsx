import { Link, useLocation } from 'react-router-dom';
import { Home, ShoppingBag, ShoppingCart, Menu, User } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { useMobileMenu } from '@/contexts/MobileMenuContext';
import { useI18n } from '@/lib/i18n';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';

export default function MobileBottomNav() {
  const location = useLocation();
  const { itemCount } = useCart();
  const { open: openMenu } = useMobileMenu();
  const { t } = useI18n();
  const { customer } = useCustomerAuth();

  const tabs = [
    { label: t('nav.home'), href: '/', icon: Home },
    { label: t('nav.shop'), href: '/shop', icon: ShoppingBag },
    { label: t('nav.cart'), href: '/cart', icon: ShoppingCart, showBadge: true },
    { label: customer ? 'প্রোফাইল' : 'লগইন', href: customer ? '/profile' : '/login', icon: User, isAccount: true },
    { label: t('nav.menu'), href: null, icon: Menu, isMenu: true },
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 md:hidden">
      <div className="bg-background/80 backdrop-blur-2xl backdrop-saturate-[1.8] border-t border-border/10">
        <div className="flex items-center justify-around h-[66px] max-w-md mx-auto">
          {tabs.map((tab) => {
            const isActive = !tab.isMenu && (
              tab.href === '/'
                ? location.pathname === '/'
                : location.pathname.startsWith(tab.href!)
            );

            if (tab.isMenu) {
              return (
                <button
                  key="menu"
                  onClick={openMenu}
                  className="flex flex-col items-center justify-center gap-1.5 flex-1 h-full text-muted-foreground/60 active:scale-95 transition-all duration-500"
                >
                  <Menu className="w-[21px] h-[21px]" />
                  <span className="text-[9px] leading-none font-medium">{tab.label}</span>
                </button>
              );
            }

            return (
              <Link
                key={tab.href}
                to={tab.href!}
                className={`flex flex-col items-center justify-center gap-1.5 flex-1 h-full relative active:scale-95 transition-all duration-500 ${
                  isActive ? 'text-primary' : 'text-muted-foreground/60'
                }`}
              >
                <div className="relative">
                  <tab.icon className="w-[21px] h-[21px]" strokeWidth={isActive ? 2.5 : 1.5} />
                  {tab.showBadge && itemCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[17px] h-[17px] px-1 bg-primary text-primary-foreground text-[8px] font-bold rounded-full flex items-center justify-center leading-none animate-bounce-in ring-2 ring-background">
                      {itemCount > 99 ? '99+' : itemCount}
                    </span>
                  )}
                  {tab.isAccount && customer && (
                    <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-success rounded-full ring-2 ring-background" />
                  )}
                </div>
                <span className={`text-[9px] leading-none transition-all ${isActive ? 'font-semibold' : 'font-medium'}`}>
                  {tab.label}
                </span>
              </Link>
            );
          })}
        </div>
        <div className="h-[env(safe-area-inset-bottom)]" />
      </div>
    </nav>
  );
}
