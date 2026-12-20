import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Link } from 'react-router-dom';
import { Phone, Mail, MapPin, Facebook, Instagram, Youtube, Loader2, Banknote } from 'lucide-react';
import { useContactInfo, usePaymentGateways, availablePaymentMethods } from '@/hooks/useSettings';
import { useSiteSettings } from '@/lib/siteSettings';
import { useI18n } from '@/lib/i18n';
import { resolveWhatsAppNumber, whatsappLink, formatBdPhoneForDisplay } from '@/lib/whatsapp';
import SiteLogo from '@/components/layout/SiteLogo';
import { Button } from '@/components/ui/button';
import { PaymentMethodName } from '@/components/payment/PaymentLogo';
import WhatsAppIcon from '@/components/common/WhatsAppIcon';

const linkClass = 'tap-safe-x inline-flex min-h-11 min-w-6 items-center text-sm text-background/75 transition-colors hover:text-background';
const headingClass = 'mb-3 text-[13px] font-semibold text-background/70';

function NewsletterForm() {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || state === 'sending') return;
    setState('sending');
    try {
      const res = await fetch('/api/subscribers.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setState('done');
      setEmail('');
    } catch {
      setState('error');
    }
  };

  if (state === 'done') {
    return <p role="status" className="text-[15px] font-medium text-background">{t('footer.subscribed')}</p>;
  }

  return (
    <form onSubmit={submit} className="w-full max-w-md" noValidate>
      <label htmlFor="footer-newsletter" className={headingClass}>{t('footer.newsletterTitle')}</label>
      <div className="mt-2 flex gap-2">
        <input
          id="footer-newsletter"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => { setEmail(e.target.value); if (state === 'error') setState('idle'); }}
          aria-label={t('footer.newsletterLabel')}
          aria-invalid={state === 'error' || undefined}
          aria-describedby={state === 'error' ? 'footer-newsletter-error' : undefined}
          placeholder="name@example.com"
          className="field-control min-h-11 flex-1"
        />
        <Button type="submit" disabled={state === 'sending'} className="shrink-0">
          {state === 'sending' && <Loader2 className="animate-spin" aria-hidden="true" />}
          {t('footer.subscribe')}
        </Button>
      </div>
      {state === 'error' && <p id="footer-newsletter-error" className="field-error">{t('footer.subscribeError')}</p>}
    </form>
  );
}

/**
 * Routes where the full footer is replaced by a one-line reassurance.
 *
 * On a phone the site footer is 1,042px — 31% of the whole checkout page —
 * of navigation, policies, a newsletter signup and social links, sitting
 * directly under the order summary. Every one of those is a way out of the
 * purchase at the moment the customer is trying to finish it, and on a 3.9-
 * screen form it is a third of the scrolling for nothing.
 *
 * The policy links people actually want mid-checkout (delivery, returns) stay,
 * as plain text links.
 */
const MINIMAL_ON = ['/checkout', '/order-confirmed'];

export default function Footer() {
  const { data: contact } = useContactInfo();
  const { data: gateways } = usePaymentGateways();
  const settings = useSiteSettings();
  const { t } = useI18n();
  const location = useLocation();

  const whatsapp = resolveWhatsAppNumber(contact, settings.whatsappUrl);
  const methods = availablePaymentMethods(gateways, settings.payment);

  const shopping = [
    { label: t('nav.shop'), href: '/shop' },
    { label: t('nav.trackOrder'), href: '/track-order' },
    { label: t('nav.wishlist'), href: '/wishlist' },
    { label: t('nav.faq'), href: '/faq' },
    { label: t('nav.contact'), href: '/contact' },
    { label: t('footer.about'), href: '/about' },
  ];
  const policies = [
    { label: t('footer.shippingPolicy'), href: '/shipping-policy' },
    { label: t('footer.returnPolicy'), href: '/return-policy' },
    { label: t('footer.refundPolicy'), href: '/refund-policy' },
    { label: t('footer.privacyPolicy'), href: '/privacy-policy' },
    { label: t('footer.terms'), href: '/terms' },
  ];

  const socialIcons = { facebook: Facebook, instagram: Instagram, youtube: Youtube } as const;
  const socialLabels = { facebook: 'Facebook', instagram: 'Instagram', youtube: 'YouTube' } as const;
  const socials = (settings.socialLinks || []).filter((s) => s.enabled && s.url.trim());

  // Mid-purchase: one line of reassurance and the two policies a buyer
  // actually checks before paying. Extra bottom space keeps it clear of the
  // sticky order bar.
  if (MINIMAL_ON.some((path) => location.pathname.startsWith(path))) {
    return (
      <footer className="border-t border-border bg-card pb-44 lg:pb-0">
        <div className="container flex flex-wrap items-center justify-center gap-x-5 gap-y-2 py-5 text-center text-sm text-muted-foreground">
          <span>© {new Date().getFullYear()} {settings.siteName || 'I Mega Mart'}</span>
          <Link to="/shipping-policy" className="tap-safe underline-offset-4 hover:text-foreground hover:underline">{t('footer.shippingPolicy')}</Link>
          <Link to="/return-policy" className="tap-safe underline-offset-4 hover:text-foreground hover:underline">{t('footer.returnPolicy')}</Link>
          {contact?.phone && (
            <a href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`} className="tap-safe inline-flex items-center gap-1.5 underline-offset-4 hover:text-foreground hover:underline">
              <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />{contact.phone}
            </a>
          )}
        </div>
      </footer>
    );
  }

  return (
    <footer className="bg-foreground text-background pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-0">
      <div className="container py-10 md:py-14">
        <div className="grid gap-8 md:grid-cols-[1.3fr_1fr_1fr_1.3fr] md:gap-10">
          <div>
            <SiteLogo loading="lazy" fetchPriority="low" onDark />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-background/75">{t('footer.tagline')}</p>
            {socials.length > 0 && (
              <div className="mt-4 flex gap-1">
                {socials.map((s) => {
                  const Icon = socialIcons[s.platform];
                  return (
                    <a key={s.platform} href={s.url} target="_blank" rel="noopener noreferrer" aria-label={socialLabels[s.platform]}
                      className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-background/75 transition-colors hover:bg-background/10 hover:text-background">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </a>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-8 md:contents">
            <nav aria-label={t('footer.quickLinks')}>
              <h2 className={headingClass}>{t('footer.quickLinks')}</h2>
              <ul>{shopping.map((l) => <li key={l.href}><Link to={l.href} className={linkClass}>{l.label}</Link></li>)}</ul>
            </nav>
            <nav aria-label={t('footer.policies')}>
              <h2 className={headingClass}>{t('footer.policies')}</h2>
              <ul>{policies.map((l) => <li key={l.href}><Link to={l.href} className={linkClass}>{l.label}</Link></li>)}</ul>
            </nav>
          </div>

          <div>
            <h2 className={headingClass}>{t('footer.contact')}</h2>
            {contact ? (
              <ul className="space-y-1">
                {contact.phone && (
                  <li><a href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`} className={`${linkClass} gap-2.5`}><Phone className="h-4 w-4 shrink-0" aria-hidden="true" />{contact.phone}</a></li>
                )}
                {whatsapp && (
                  <li><a href={whatsappLink(whatsapp)} target="_blank" rel="noopener noreferrer" className={`${linkClass} gap-2.5`}>
                    <WhatsAppIcon />
                    WhatsApp {formatBdPhoneForDisplay(whatsapp)}
                  </a></li>
                )}
                {contact.email && (
                  <li><a href={`mailto:${contact.email}`} className={`${linkClass} gap-2.5 break-all`}><Mail className="h-4 w-4 shrink-0" aria-hidden="true" />{contact.email}</a></li>
                )}
                {contact.address && (
                  <li className="flex min-h-10 items-start gap-2.5 pt-2 text-sm text-background/75"><MapPin className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />{contact.address}</li>
                )}
              </ul>
            ) : (
              <p className="text-sm text-background/75">
                {t('footer.contactUnavailable')}{' '}
                <Link to="/contact" className="font-medium text-background underline underline-offset-4">{t('nav.contact')}</Link>
              </p>
            )}
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-8 border-t border-white/[.12] pt-8 md:flex-row md:items-end md:justify-between">
          <NewsletterForm />
          <div>
            <h2 className={headingClass}>{t('footer.payment')}</h2>
            <ul className="flex flex-wrap gap-2">
              {methods.map((m) => (
                <li key={m} className="inline-flex h-11 items-center gap-2 rounded-lg bg-card px-3 text-sm font-medium text-foreground">
                  {m === 'cod' && <Banknote className="h-4 w-4" aria-hidden="true" />}
                  <PaymentMethodName method={m} codLabel={t('checkout.cod')} />
                </li>
              ))}
            </ul>
          </div>
        </div>

        <p className="mt-8 border-t border-white/[.12] pt-6 text-[13px] text-background/70">© {new Date().getFullYear()} {settings.siteName}. {t('footer.rights')}</p>
      </div>
    </footer>
  );
}
