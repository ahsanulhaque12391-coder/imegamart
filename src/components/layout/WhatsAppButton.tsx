import { useLocation } from 'react-router-dom';
import { useSiteSettings } from '@/lib/siteSettings';
import { useContactInfo } from '@/hooks/useSettings';
import { resolveWhatsAppNumber, whatsappLink } from '@/lib/whatsapp';
import { useI18n } from '@/lib/i18n';
import WhatsAppIcon from '@/components/common/WhatsAppIcon';
import { trackContact } from '@/lib/pixelEvents';

/** Kept away from purchase controls: not rendered on cart, checkout or payment routes. */
const HIDDEN_ON = ['/cart', '/checkout', '/order-confirmed', '/bkash'];

export default function WhatsAppButton() {
  const settings = useSiteSettings();
  const { data: contact } = useContactInfo();
  const { t } = useI18n();
  const location = useLocation();

  if (settings.whatsappEnabled === false) return null;
  if (HIDDEN_ON.some((p) => location.pathname.startsWith(p))) return null;

  // Same resolver as the contact page — never the placeholder default.
  const number = resolveWhatsAppNumber(contact, settings.whatsappUrl);
  if (!number) return null;

  return (
    <a
      href={whatsappLink(number)}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => trackContact()}
      aria-label={t('whatsapp.label')}
      title={t('whatsapp.label')}
      className="fixed bottom-[calc(6.25rem+env(safe-area-inset-bottom))] right-4 z-30 inline-flex h-12 w-12 items-center justify-center rounded-full bg-success text-success-foreground shadow-overlay transition-transform hover:scale-105 md:bottom-6 md:right-6"
    >
      <WhatsAppIcon className="h-6 w-6" />
    </a>
  );
}
