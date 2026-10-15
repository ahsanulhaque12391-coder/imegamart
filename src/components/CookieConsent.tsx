import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { getConsentStatus, setConsentStatus } from '@/lib/cookieConsent';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';

interface Props {
  onAccept: () => void;
  onDecline: () => void;
}

/** Measurement runs unless the visitor presses "Decline", which turns it off at once. */
export default function CookieConsent({ onAccept, onDecline }: Props) {
  const [visible, setVisible] = useState(false);
  const { t } = useI18n();
  const location = useLocation();
  // Checkout pins its own order bar to the bottom of the screen. This banner
  // is above it in the stacking order, so without an offset it sits directly
  // on top of "Place order" — the customer cannot buy anything until they
  // deal with a cookie notice. Lift it clear instead.
  const overStickyBar = location.pathname.startsWith('/checkout');

  useEffect(() => {
    if (!getConsentStatus()) {
      const timer = setTimeout(() => setVisible(true), 1500);
      return () => clearTimeout(timer);
    }
  }, []);

  if (!visible) return null;

  const decide = (status: 'accepted' | 'declined') => {
    setConsentStatus(status);
    setVisible(false);
    if (status === 'accepted') onAccept(); else onDecline();
  };

  return (
    <div
      role="region"
      aria-label={t('cookie.label')}
      className={`fixed inset-x-0 z-[70] p-3 animate-in fade-in slide-in-from-bottom-4 duration-300 sm:p-4 safe-bottom ${overStickyBar ? 'bottom-36 lg:bottom-0' : 'bottom-0'}`}
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-3 rounded-xl border border-border bg-background p-4 shadow-overlay sm:flex-row sm:items-center sm:gap-5">
        <p className="flex-1 text-[15px] leading-relaxed text-foreground">{t('cookie.text')}</p>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => decide('declined')}>
            {t('cookie.decline')}
          </Button>
          <Button className="flex-1 sm:flex-none" onClick={() => decide('accepted')}>
            {t('cookie.accept')}
          </Button>
        </div>
      </div>
    </div>
  );
}
