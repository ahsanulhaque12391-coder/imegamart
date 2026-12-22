import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Link } from 'react-router-dom';
import { Phone, Mail, MapPin, Facebook, Instagram, Youtube, Loader2, Banknote, ArrowUpRight } from 'lucide-react';
import { useContactInfo, usePaymentGateways, availablePaymentMethods } from '@/hooks/useSettings';
import { useSiteSettings } from '@/lib/siteSettings';
import { useI18n } from '@/lib/i18n';
import { resolveWhatsAppNumber, whatsappLink, formatBdPhoneForDisplay } from '@/lib/whatsapp';
import SiteLogo from '@/components/layout/SiteLogo';
import { Button } from '@/components/ui/button';
import { PaymentMethodName } from '@/components/payment/PaymentLogo';
import WhatsAppIcon from '@/components/common/WhatsAppIcon';
import { trackContact } from '@/lib/pixelEvents';

const linkClass = 'tap-safe-x inline-flex min-h-11 min-w-6 items-center text-sm text-foreground/70 transition-colors hover:text-primary';
const headingClass = 'mb-3 text-[13px] font-extrabold uppercase tracking-wider text-foreground';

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
    return <p role="status" className="text-[15px] font-medium text-primary">{t('footer.subscribed')}</p>;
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
    { label: t('nav.account'), href: '/profile' },
    { label: t('nav.wishlist'), href: '/wishlist' },
  ];
  const policies = [
    { label: t('nav.contact'), href: '/contact' },
    { label: t('footer.about'), href: '/about' },
    { label: t('nav.faq'), href: '/faq' },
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
    <footer className="relative mb-[60px] overflow-hidden pb-8 pt-14 md:mb-0"
      style={{ background: 'radial-gradient(60% 70% at 10% 85%, rgba(215,26,40,.14), transparent 70%), radial-gradient(55% 60% at 92% 30%, rgba(215,26,40,.10), transparent 70%), linear-gradient(180deg,#f8f9fa 0%,#fdf2f3 100%)' }}>
      <div className="relative mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <h2 className="mb-8 text-center text-2xl font-extrabold tracking-tight text-gray-900 sm:mb-10 sm:text-3xl lg:text-4xl">
          {t('footer.heading')}
        </h2>
        <div className="rounded-3xl border border-white bg-white px-6 pb-6 pt-10 shadow-[0_20px_60px_-25px_rgba(15,23,42,0.25)] sm:px-10 sm:pt-12 lg:px-14">
          <div className="grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-4">
            <div className="col-span-2 lg:col-span-2 lg:pr-10">
              <Link to="/" className="mb-4 inline-flex items-center" aria-label={settings.siteName}>
                <SiteLogo loading="lazy" fetchPriority="low" className="h-9 max-w-[200px] object-contain" />
              </Link>
              <p className="max-w-sm text-sm leading-relaxed text-gray-500">{t('footer.tagline')}</p>
              <div className="mt-6 max-w-md"><NewsletterForm /></div>
            </div>
            <nav aria-label={t('footer.shop')}>
              <h3 className="mb-4 text-[15px] font-semibold text-gray-900">{t('footer.shop')}</h3>
              <ul className="space-y-2.5 text-sm text-gray-500">
                {shopping.map((l) => <li key={l.href}><Link to={l.href} className="transition-colors hover:text-primary">{l.label}</Link></li>)}
              </ul>
            </nav>
            <nav aria-label={t('footer.company')}>
              <h3 className="mb-4 text-[15px] font-semibold text-gray-900">{t('footer.company')}</h3>
              <ul className="space-y-2.5 text-sm text-gray-500">
                {policies.map((l) => <li key={l.href}><Link to={l.href} className="transition-colors hover:text-primary">{l.label}</Link></li>)}
              </ul>
            </nav>
          </div>

          <div className="mt-10 flex flex-col justify-between gap-7 rounded-2xl bg-primary/[0.06] px-6 py-7 sm:px-10 md:flex-row md:items-start">
            <div className="min-w-0">
              <h3 className="mb-3.5 text-[15px] font-semibold text-gray-900">{t('footer.getInTouch')}</h3>
              {contact ? (
                <ul className="space-y-2.5 text-sm text-gray-600">
                  {contact.phone && (
                    <li><a href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`} className="flex items-start gap-2.5 transition-colors hover:text-primary"><Phone className="h-[18px] w-[18px] shrink-0 text-gray-400" aria-hidden="true" />{contact.phone}</a></li>
                  )}
                  {whatsapp && (
                    <li><a href={whatsappLink(whatsapp)} target="_blank" rel="noopener noreferrer" onClick={() => trackContact()} className="flex items-start gap-2.5 transition-colors hover:text-primary"><WhatsAppIcon className="h-[18px] w-[18px] shrink-0 text-gray-400" />WhatsApp {formatBdPhoneForDisplay(whatsapp)}</a></li>
                  )}
                  {contact.email && (
                    <li><a href={`mailto:${contact.email}`} className="flex items-start gap-2.5 break-all transition-colors hover:text-primary"><Mail className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />{contact.email}</a></li>
                  )}
                  {contact.address && (
                    <li className="flex items-start gap-2.5"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />{contact.address}</li>
                  )}
                </ul>
              ) : (
                <p className="text-sm text-gray-500">
                  {t('footer.contactUnavailable')}{' '}
                  <Link to="/contact" className="font-medium text-primary underline underline-offset-4">{t('nav.contact')}</Link>
                </p>
              )}
            </div>
            <div className="shrink-0">
              <h3 className="mb-3.5 text-[15px] font-semibold text-gray-900">{t('footer.followUs')}</h3>
              {socials.length > 0 && (
                <div className="flex flex-wrap gap-2.5">
                  {socials.map((s) => {
                    const Icon = socialIcons[s.platform];
                    return (
                      <a key={s.platform} href={s.url} target="_blank" rel="noopener noreferrer" aria-label={socialLabels[s.platform]}
                        className="flex h-10 w-10 items-center justify-center rounded-xl border border-gray-100 bg-white/80 text-gray-600 shadow-sm transition-all hover:-translate-y-0.5 hover:border-transparent hover:bg-primary hover:text-white">
                        <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                      </a>
                    );
                  })}
                </div>
              )}
              <h3 className="mb-3 mt-6 text-[15px] font-semibold text-gray-900">{t('footer.payment')}</h3>
              <ul className="flex flex-wrap gap-2">
                {methods.map((m) => (
                  <li key={m} className="inline-flex h-9 w-fit items-center gap-1.5 whitespace-nowrap rounded-lg border border-gray-100 bg-white px-2.5 text-xs font-medium text-gray-700">
                    {m === 'cod' && <Banknote className="h-4 w-4" aria-hidden="true" />}
                    <PaymentMethodName method={m} codLabel={t('checkout.cod')} />
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="mt-8 flex flex-col items-center justify-between gap-4 border-t border-gray-100 pt-6 md:flex-row">
            <p className="order-2 text-[13px] text-gray-400 md:order-1">© {new Date().getFullYear()} {settings.siteName}. {t('footer.rights')}</p>
            <a
              href="https://growthmakersit.tech"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Powered by Growth Makers IT"
              className="group order-3 inline-flex items-center gap-2 rounded-full border border-gray-100 bg-white py-1 pl-3 pr-1 shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              <span className="text-[10px] font-extrabold tracking-wider text-slate-400">POWERED BY</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-primary to-[#ff4d4f] px-2.5 py-1 text-[10px] font-extrabold tracking-wider text-white">
                GROWTH MAKERS IT
                <ArrowUpRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
              </span>
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
