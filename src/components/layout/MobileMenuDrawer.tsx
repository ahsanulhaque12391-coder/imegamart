import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { X, Home, Store, Flame, PackageSearch, Heart, CircleHelp, Phone, LayoutGrid, User } from 'lucide-react';
import { useMobileMenu } from '@/contexts/MobileMenuContext';
import { useCategories } from '@/hooks/useCategories';
import { categoryTree } from '@/lib/categoryTree';
import { useProducts } from '@/hooks/useProducts';
import { useModalA11y } from '@/hooks/useModalA11y';
import { useI18n } from '@/lib/i18n';
import SiteLogo from '@/components/layout/SiteLogo';
import WhatsAppIcon from '@/components/common/WhatsAppIcon';
import { useContactInfo } from '@/hooks/useSettings';
import { useSiteSettings } from '@/lib/siteSettings';
import { resolveWhatsAppNumber, whatsappLink } from '@/lib/whatsapp';
import { trackContact } from '@/lib/pixelEvents';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import { categoryPath } from '@/lib/storeLinks';

const rowClass = 'mx-2 flex items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 hover:text-primary';
const headingClass = 'px-4 py-2 text-xs font-bold uppercase tracking-wider text-gray-500';

/**
 * Phone menu drawer — slides in from the LEFT (85% wide, max 384px):
 * logo bar, Main Menu, Categories with thumbnails, Support, sign-in footer.
 */
export default function MobileMenuDrawer() {
  const { t } = useI18n();
  const { isOpen, close } = useMobileMenu();
  const location = useLocation();
  const { data: categories = [] } = useCategories();
  const { data: products } = useProducts();
  const panelRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const settings = useSiteSettings();
  const { data: contact } = useContactInfo();
  const { customer } = useCustomerAuth();
  const whatsappNumber = settings.whatsappEnabled === false ? '' : resolveWhatsAppNumber(contact, settings.whatsappUrl);
  const phone = contact?.phone?.trim();

  useEffect(() => {
    if (isOpen) { setMounted(true); return; }
    const id = window.setTimeout(() => setMounted(false), 300);
    return () => window.clearTimeout(id);
  }, [isOpen]);

  useModalA11y(isOpen, panelRef, close);
  const menuCategories = useMemo(() => categoryTree(categories, products), [categories, products]);

  if (!mounted && !isOpen) return null;

  const mainMenu = [
    { label: t('nav.home'), href: '/', Icon: Home },
    { label: t('nav.shop'), href: '/shop', Icon: Store },
    ...(settings.hotOffer.enabled ? [{ label: settings.hotOffer.label.trim() || t('nav.hotOffer'), href: settings.hotOffer.link, Icon: Flame, hot: true }] : []),
    { label: t('nav.trackOrder'), href: '/track-order', Icon: PackageSearch },
    { label: t('nav.wishlist'), href: '/wishlist', Icon: Heart },
  ];

  return (
    <div className="fixed inset-0 z-[60] lg:hidden">
      <div className={`absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity ${isOpen ? 'opacity-100' : 'opacity-0'}`}
        onClick={close} aria-hidden="true" />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-label={t('nav.menu')} tabIndex={-1}
        className={`absolute bottom-0 left-0 top-0 flex w-[85%] max-w-sm flex-col overflow-hidden bg-white shadow-2xl transition-transform duration-300 ease-out ${isOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex h-16 items-center justify-between border-b bg-gray-50 px-5">
          <SiteLogo loading="lazy" fetchPriority="low" className="h-8 max-w-[150px] object-contain" />
          <button type="button" onClick={close} aria-label={t('menu.close')}
            className="-mr-2 rounded-full p-2 text-gray-500 transition-colors hover:bg-gray-200 hover:text-gray-900">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto overscroll-contain py-2" aria-label={t('nav.main')}>
          <p className={headingClass}>{t('menu.mainMenu')}</p>
          {mainMenu.map(({ label, href, Icon, hot }) => hot ? (
            <Link key={href} to={href} onClick={close}
              className="mx-2 my-1 flex items-center gap-3 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white">
              <Icon className="h-5 w-5" aria-hidden="true" />{label}
            </Link>
          ) : (
            <Link key={href} to={href} onClick={close}
              aria-current={location.pathname === href ? 'page' : undefined}
              className={`${rowClass} ${location.pathname === href ? 'text-primary' : ''}`}>
              <Icon className="h-5 w-5 text-gray-400" aria-hidden="true" />{label}
            </Link>
          ))}

          {menuCategories.length > 0 && (
            <>
              <p className={`${headingClass} mt-2 border-t border-gray-100 px-4 py-4`}>{t('nav.categories')}</p>
              {menuCategories.map((c) => (
                <Link key={c.slug} to={categoryPath(c.slug)} onClick={close}
                  className="mx-2 flex items-center gap-3 rounded-lg px-4 py-2.5 text-sm font-medium text-gray-700 transition-colors hover:bg-primary/5 hover:text-primary">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gray-100 text-gray-600 ring-1 ring-gray-200">
                    {c.image
                      ? <img src={c.image} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                      : <LayoutGrid className="h-5 w-5" aria-hidden="true" />}
                  </span>
                  <span className="min-w-0 truncate">{c.name}</span>
                </Link>
              ))}
            </>
          )}

          <p className={`${headingClass} mt-2 border-t border-gray-100 px-4 py-4`}>{t('menu.support')}</p>
          <Link to="/faq" onClick={close} className={rowClass}>
            <CircleHelp className="h-5 w-5 text-gray-400" aria-hidden="true" />{t('nav.help')}
          </Link>
          <Link to="/contact" onClick={close} className={rowClass}>
            <Phone className="h-5 w-5 text-gray-400" aria-hidden="true" />{t('nav.contact')}
          </Link>
          {whatsappNumber && (
            <a href={whatsappLink(whatsappNumber)} target="_blank" rel="noopener noreferrer"
              onClick={() => { trackContact(); close(); }} className={rowClass}>
              <WhatsAppIcon className="h-5 w-5 text-success" />WhatsApp
            </a>
          )}
          {phone && (
            <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className={rowClass}>
              <Phone className="h-5 w-5 text-gray-400" aria-hidden="true" />{phone}
            </a>
          )}
        </nav>

        <div className="border-t border-gray-100 bg-gray-50 p-5">
          <Link to={customer ? '/profile' : '/login'} onClick={close}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 font-bold text-white shadow-sm transition hover:brightness-95">
            <User className="h-5 w-5" aria-hidden="true" />
            {customer ? t('nav.account') : `${t('nav.signIn')} / Register`}
          </Link>
        </div>
      </div>
    </div>
  );
}
