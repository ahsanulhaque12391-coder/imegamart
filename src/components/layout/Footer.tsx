import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Phone, Mail, MapPin, Facebook, Instagram, Youtube, Loader2, Banknote } from 'lucide-react';
import { useContactInfo, usePaymentGateways, availablePaymentMethods } from '@/hooks/useSettings';
import { useSiteSettings } from '@/lib/siteSettings';
import { useI18n } from '@/lib/i18n';
import { resolveWhatsAppNumber, whatsappLink, formatBdPhoneForDisplay } from '@/lib/whatsapp';
import SiteLogo from '@/components/layout/SiteLogo';
import { Button } from '@/components/ui/button';
import bkashIcon from '@/assets/bkash.webp';
import nagadIcon from '@/assets/nagad.webp';

const linkClass = 'inline-flex min-h-10 items-center text-[15px] text-foreground/80 transition-colors hover:text-primary';
const headingClass = 'mb-3 text-sm font-semibold text-foreground';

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
    return <p role="status" className="text-[15px] font-medium text-success">{t('footer.subscribed')}</p>;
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

export default function Footer() {
  const { data: contact } = useContactInfo();
  const { data: gateways } = usePaymentGateways();
  const settings = useSiteSettings();
  const { t } = useI18n();

  const whatsapp = resolveWhatsAppNumber(contact, settings.whatsappUrl);
  const methods = availablePaymentMethods(gateways);

  const shopping = [
    { label: t('nav.shop'), href: '/shop' },
    { label: t('nav.trackOrder'), href: '/track-order' },
    { label: t('nav.faq'), href: '/faq' },
    { label: t('nav.contact'), href: '/contact' },
  ];
  const policies = [
    { label: t('footer.shippingPolicy'), href: '/shipping-policy' },
    { label: t('footer.returnPolicy'), href: '/return-policy' },
    { label: t('footer.refundPolicy'), href: '/refund-policy' },
  ];

  const socialIcons = { facebook: Facebook, instagram: Instagram, youtube: Youtube } as const;
  const socialLabels = { facebook: 'Facebook', instagram: 'Instagram', youtube: 'YouTube' } as const;
  const socials = (settings.socialLinks || []).filter((s) => s.enabled && s.url.trim());

  return (
    <footer className="border-t border-border bg-secondary/60 pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
      <div className="container py-10 md:py-12">
        <div className="grid gap-8 md:grid-cols-[1.3fr_1fr_1fr_1.3fr] md:gap-10">
          <div>
            <SiteLogo loading="lazy" fetchPriority="low" />
            <p className="mt-3 max-w-xs text-[15px] text-muted-foreground">{t('footer.tagline')}</p>
            {socials.length > 0 && (
              <div className="mt-4 flex gap-1">
                {socials.map((s) => {
                  const Icon = socialIcons[s.platform];
                  return (
                    <a key={s.platform} href={s.url} target="_blank" rel="noopener noreferrer" aria-label={socialLabels[s.platform]}
                      className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-foreground/80 transition-colors hover:bg-background hover:text-primary">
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
                    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-[10px] font-bold" aria-hidden="true">WA</span>
                    WhatsApp {formatBdPhoneForDisplay(whatsapp)}
                  </a></li>
                )}
                {contact.email && (
                  <li><a href={`mailto:${contact.email}`} className={`${linkClass} gap-2.5 break-all`}><Mail className="h-4 w-4 shrink-0" aria-hidden="true" />{contact.email}</a></li>
                )}
                {contact.address && (
                  <li className="flex min-h-10 items-start gap-2.5 pt-2 text-[15px] text-foreground/80"><MapPin className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />{contact.address}</li>
                )}
              </ul>
            ) : (
              <p className="text-[15px] text-muted-foreground">
                {t('footer.contactUnavailable')}{' '}
                <Link to="/contact" className="font-medium text-foreground underline underline-offset-4">{t('nav.contact')}</Link>
              </p>
            )}
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-8 border-t border-border pt-8 md:flex-row md:items-end md:justify-between">
          <NewsletterForm />
          <div>
            <h2 className={headingClass}>{t('footer.payment')}</h2>
            <ul className="flex flex-wrap gap-2">
              {methods.includes('cod') && (
                <li className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-background px-3 text-sm font-medium">
                  <Banknote className="h-4 w-4" aria-hidden="true" />{t('checkout.cod')}
                </li>
              )}
              {methods.includes('bkash') && (
                <li className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-background px-3 text-sm font-medium">
                  <img src={bkashIcon} alt="" className="h-5 w-5 object-contain" loading="lazy" width={20} height={20} />bKash
                </li>
              )}
              {methods.includes('nagad') && (
                <li className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-background px-3 text-sm font-medium">
                  <img src={nagadIcon} alt="" className="h-5 w-5 object-contain" loading="lazy" width={20} height={20} />Nagad
                </li>
              )}
            </ul>
          </div>
        </div>

        <p className="mt-8 text-sm text-muted-foreground">© {new Date().getFullYear()} {settings.siteName}. {t('footer.rights')}</p>
      </div>
    </footer>
  );
}
