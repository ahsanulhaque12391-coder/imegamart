import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Store, Flame, ShoppingCart, User, MessageCircle, X, Home } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import { useContactInfo } from '@/hooks/useSettings';
import { useSiteSettings } from '@/lib/siteSettings';
import { resolveWhatsAppNumber, whatsappLink } from '@/lib/whatsapp';
import WhatsAppIcon from '@/components/common/WhatsAppIcon';
import { trackContact } from '@/lib/pixelEvents';

const HIDDEN_ON = ['/checkout'];

/**
 * Phone bottom bar: Shop · Offers · raised Chat circle (WhatsApp/Call popover)
 * · Cart · Profile, on a white rounded-top bar.
 */
export default function MobileBottomNav() {
  const location = useLocation();
  const { itemCount } = useCart();
  const { t } = useI18n();
  const fmt = useFormat();
  const { customer } = useCustomerAuth();
  const settings = useSiteSettings();
  const { data: contact } = useContactInfo();
  const [chatOpen, setChatOpen] = useState(false);
  const whatsapp = settings.whatsappEnabled === false ? '' : resolveWhatsAppNumber(contact, settings.whatsappUrl);
  const phone = contact?.phone?.trim();

  if (HIDDEN_ON.some((p) => location.pathname.startsWith(p))) return null;

  const isActive = (href: string) => (href === '/' ? location.pathname === '/' : location.pathname.startsWith(href.split('?')[0]));
  const tabClass = (active: boolean) =>
    `flex min-w-0 flex-col items-center justify-center gap-1 px-1 pb-2 pt-2.5 transition-colors ${active ? 'text-primary' : 'text-slate-500'}`;
  const labelClass = (active: boolean) => `text-[10.5px] leading-none ${active ? 'font-bold' : 'font-medium'}`;

  const tab = (label: string, href: string, Icon: typeof Store) => {
    const active = isActive(href) && !(href.includes('offer') && !location.search.includes('offer'));
    return (
      <Link key={href} to={href} aria-current={active ? 'page' : undefined} className={tabClass(active)}>
        <Icon className="h-[21px] w-[21px]" strokeWidth={active ? 2.1 : 1.8} aria-hidden="true" />
        <span className={labelClass(active)}>{label}</span>
      </Link>
    );
  };

  const cartActive = isActive('/cart');
  const profileHref = customer ? '/profile' : '/login';
  const profileActive = isActive(profileHref);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[45] md:hidden">
      {chatOpen && (
        <div className="pointer-events-auto absolute bottom-[calc(100%+12px)] left-1/2 z-[60] w-[182px] -translate-x-1/2 space-y-1 rounded-2xl border border-gray-200/80 bg-white/95 p-1.5 shadow-[0_14px_36px_rgba(15,23,42,0.18)] backdrop-blur-xl">
          {whatsapp && (
            <a href={whatsappLink(whatsapp)} target="_blank" rel="noopener noreferrer" onClick={() => { trackContact(); setChatOpen(false); }}
              className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 transition hover:bg-gray-50">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#25D366] text-white"><WhatsAppIcon className="h-4 w-4" /></span>
              <span className="text-xs font-semibold text-gray-800">WhatsApp</span>
            </a>
          )}
          {phone && (
            <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} onClick={() => setChatOpen(false)}
              className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 transition hover:bg-gray-50">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary text-white">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h2.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" /></svg>
              </span>
              <span className="text-xs font-semibold text-gray-800">Call Now</span>
            </a>
          )}
        </div>
      )}
      <nav aria-label={t('nav.mobile')}
        className="pointer-events-auto relative rounded-t-[24px] border-t border-gray-200/80 bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_30px_rgba(15,23,42,0.09)] backdrop-blur-xl">
        <div className="mx-auto grid max-w-md grid-cols-5 items-end">
          {tab(t('nav.shop'), '/shop', Store)}
          {settings.hotOffer.enabled ? tab(settings.hotOffer.label.trim() || t('nav.offers'), settings.hotOffer.link || '/shop?offer=1', Flame) : tab(t('nav.home'), '/', Home)}
          <div className="flex flex-col items-center justify-end pb-2">
            <button type="button" onClick={() => setChatOpen((v) => !v)} aria-expanded={chatOpen} aria-label={t('nav.chat')}
              className="-mt-4 mb-1.5 flex h-12 w-12 items-center justify-center rounded-full bg-primary text-white ring-4 ring-white transition-transform duration-200 active:scale-95">
              {chatOpen ? <X className="h-[23px] w-[23px]" aria-hidden="true" /> : <MessageCircle className="h-[23px] w-[23px]" aria-hidden="true" />}
            </button>
            <span className={`text-[10.5px] leading-none ${chatOpen ? 'font-bold text-primary' : 'font-medium text-slate-500'}`}>{t('nav.chat')}</span>
          </div>
          <Link to="/cart" aria-current={cartActive ? 'page' : undefined} className={tabClass(cartActive)}
            aria-label={itemCount > 0 ? t('nav.cartWithCount', { count: fmt.number(itemCount) }) : t('nav.cart')}>
            <span className="relative">
              <ShoppingCart className="h-[21px] w-[21px]" strokeWidth={cartActive ? 2.1 : 1.8} aria-hidden="true" />
              {itemCount > 0 && (
                <span aria-hidden="true" className="absolute -right-2 -top-1.5 grid h-4 min-w-[16px] place-items-center rounded-full bg-primary px-1 text-[9px] font-bold text-white">
                  {itemCount > 99 ? '99+' : fmt.number(itemCount)}
                </span>
              )}
            </span>
            <span className={labelClass(cartActive)}>{t('nav.cart')}</span>
          </Link>
          <Link to={profileHref} aria-current={profileActive ? 'page' : undefined} className={tabClass(profileActive)}>
            <User className="h-[21px] w-[21px]" strokeWidth={profileActive ? 2.1 : 1.8} aria-hidden="true" />
            <span className={labelClass(profileActive)}>{customer ? t('nav.profile') : t('nav.signIn')}</span>
          </Link>
        </div>
      </nav>
    </div>
  );
}
