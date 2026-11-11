import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight, X } from 'lucide-react';
import { useMobileMenu } from '@/contexts/MobileMenuContext';
import { useCategories } from '@/hooks/useCategories';
import { useProducts } from '@/hooks/useProducts';
import { useModalA11y } from '@/hooks/useModalA11y';
import { useI18n } from '@/lib/i18n';
import SiteLogo from '@/components/layout/SiteLogo';
import WhatsAppIcon from '@/components/common/WhatsAppIcon';
import { useContactInfo } from '@/hooks/useSettings';
import { useSiteSettings } from '@/lib/siteSettings';
import { resolveWhatsAppNumber, whatsappLink } from '@/lib/whatsapp';
import { trackContact } from '@/lib/pixelEvents';

const NAV_KEYS = [
  { key: 'nav.shop', href: '/shop' },
  { key: 'nav.trackOrder', href: '/track-order' },
  { key: 'nav.wishlist', href: '/wishlist' },
  { key: 'nav.contact', href: '/contact' },
  { key: 'nav.faq', href: '/faq' },
];

const rowClass = 'flex min-h-12 items-center justify-between rounded-lg px-3 text-base font-medium text-foreground transition-colors hover:bg-secondary';

export default function MobileMenuDrawer() {
  const { t } = useI18n();
  const { isOpen, close } = useMobileMenu();
  const location = useLocation();
  const { data: categories = [] } = useCategories();
  const { data: products } = useProducts();
  const panelRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  // The floating WhatsApp button is desktop-only (the dock owns the phone's bottom edge), so the menu carries it here.
  const settings = useSiteSettings();
  const { data: contact } = useContactInfo();
  const whatsappNumber = settings.whatsappEnabled === false ? '' : resolveWhatsAppNumber(contact, settings.whatsappUrl);

  // Keep the node mounted briefly after closing so the slide-out can finish.
  useEffect(() => {
    if (isOpen) { setMounted(true); return; }
    const id = window.setTimeout(() => setMounted(false), 200);
    return () => window.clearTimeout(id);
  }, [isOpen]);

  useModalA11y(isOpen, panelRef, close);

  const menuCategories = useMemo(() => {
    const active = categories.filter((c) => c.isActive);
    if (!products) return active;
    const withProducts = new Set(products.map((p) => p.categorySlug));
    return active.filter((c) => withProducts.has(c.slug));
  }, [categories, products]);

  if (!mounted && !isOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] lg:hidden">
      <div
        className={`absolute inset-0 bg-foreground/40 transition-opacity duration-200 ${isOpen ? 'opacity-100' : 'opacity-0'}`}
        onClick={close}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('nav.menu')}
        tabIndex={-1}
        className={`absolute bottom-0 right-0 top-0 flex w-[min(320px,86vw)] flex-col bg-card shadow-overlay transition-transform duration-200 ease-out ${isOpen ? 'translate-x-0' : 'translate-x-full'}`}
      >
        <div className="flex h-16 items-center justify-between border-b border-border px-4">
          <SiteLogo loading="lazy" fetchPriority="low" />
          <button type="button" onClick={close} className="inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-secondary" aria-label={t('menu.close')}>
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto overscroll-contain p-3" aria-label={t('nav.main')}>
          {NAV_KEYS.map((l) => (
            <Link
              key={l.href}
              to={l.href}
              onClick={close}
              aria-current={location.pathname === l.href ? 'page' : undefined}
              className={`${rowClass} ${location.pathname === l.href ? 'text-brand-ink' : ''}`}
            >
              {t(l.key)}
              <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </Link>
          ))}

          {whatsappNumber && (
            <a href={whatsappLink(whatsappNumber)} target="_blank" rel="noopener noreferrer" onClick={() => trackContact()} className={`${rowClass} md:hidden`}>
              <span className="inline-flex items-center gap-2.5"><WhatsAppIcon className="h-5 w-5 text-success" />{t('whatsapp.label')}</span>
              <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </a>
          )}

          {menuCategories.length > 0 && (
            <div className="mt-3 border-t border-border pt-3">
              <p className="px-3 pb-1 text-sm font-semibold text-muted-foreground">{t('nav.categories')}</p>
              {menuCategories.map((c) => (
                <Link key={c.slug} to={`/shop?cat=${encodeURIComponent(c.slug)}`} onClick={close} className={rowClass}>
                  {c.name}
                  <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                </Link>
              ))}
            </div>
          )}
        </nav>

      </div>
    </div>
  );
}
