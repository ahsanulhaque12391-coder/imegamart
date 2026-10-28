import { useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useFloatingAvoid } from '@/hooks/useFloatingAvoid';
import { useSiteSettings } from '@/lib/siteSettings';
import { useContactInfo } from '@/hooks/useSettings';
import { resolveWhatsAppNumber, whatsappLink } from '@/lib/whatsapp';
import { useI18n } from '@/lib/i18n';
import WhatsAppIcon from '@/components/common/WhatsAppIcon';
import { trackContact } from '@/lib/pixelEvents';

/**
 * Desktop/tablet only: on phones the floating dock already takes the bottom of
 * the screen, so WhatsApp lives in the menu drawer and the footer instead.
 * Kept away from purchase controls: not rendered on cart, checkout or payment routes.
 */
const HIDDEN_ON = ['/cart', '/checkout', '/order-confirmed', '/bkash'];

export default function WhatsAppButton() {
  const settings = useSiteSettings();
  const { data: contact } = useContactInfo();
  const { t } = useI18n();
  const location = useLocation();
  const ref = useRef<HTMLAnchorElement>(null);
  const covering = useFloatingAvoid(ref);

  if (settings.whatsappEnabled === false) return null;
  if (HIDDEN_ON.some((p) => location.pathname.startsWith(p))) return null;

  // Same resolver as the contact page — never the placeholder default.
  const number = resolveWhatsAppNumber(contact, settings.whatsappUrl);
  if (!number) return null;

  return (
    <a
      ref={ref}
      aria-hidden={covering || undefined}
      tabIndex={covering ? -1 : undefined}
      href={whatsappLink(number)}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => trackContact()}
      aria-label={t('whatsapp.label')}
      title={t('whatsapp.label')}
      className={`fixed bottom-6 right-6 z-30 hidden h-12 w-12 items-center justify-center rounded-full bg-success text-success-foreground shadow-overlay transition-[opacity,transform] duration-200 hover:scale-105 md:inline-flex ${covering ? 'pointer-events-none opacity-0' : ''}`}
    >
      <WhatsAppIcon className="h-6 w-6" />
    </a>
  );
}
