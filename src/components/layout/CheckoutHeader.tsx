import { Link } from 'react-router-dom';
import { ShoppingBag } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { useSiteSettings } from '@/lib/siteSettings';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import SiteLogo from '@/components/layout/SiteLogo';

/** The checkout has the logo and the way back to the cart: nothing else to tap away to. */
export default function CheckoutHeader() {
  const { itemCount } = useCart();
  const { t } = useI18n();
  const fmt = useFormat();
  const { siteName } = useSiteSettings();
  return (
    <header className="border-b border-border bg-white">
      <div className="checkout-width flex h-16 items-center justify-between">
        <Link to="/" aria-label={`${siteName} — ${t('nav.home')}`}>
          <SiteLogo alt={siteName} className="h-7 max-w-[170px] object-contain" />
        </Link>
        <Link to="/cart" aria-label={itemCount > 0 ? t('nav.cartWithCount', { count: fmt.number(itemCount) }) : t('nav.cart')} className="-mr-2.5 grid h-11 w-11 place-items-center text-brand-ink">
          <ShoppingBag className="h-[22px] w-[22px]" aria-hidden="true" />
        </Link>
      </div>
    </header>
  );
}
