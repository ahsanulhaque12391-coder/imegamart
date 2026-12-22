import { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Phone, Mail, MapPin, MessageCircle, Send } from 'lucide-react';
import { useContactInfo } from '@/hooks/useSettings';
import { useSiteSettings } from '@/lib/siteSettings';
import { resolveWhatsAppNumber, whatsappLink, formatBdPhoneForDisplay } from '@/lib/whatsapp';
import { useShareImage } from '@/lib/shareImage';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/checkout/CheckoutFields';
import PolicyLayout from '@/components/common/PolicyLayout';
import { trackContact } from '@/lib/pixelEvents';

/**
 * The previous form showed "message sent" without sending anything (there is no
 * contact endpoint). It now composes the message in WhatsApp or the email app,
 * using the business contact details saved in admin settings.
 */
export default function ContactPage() {
  const { data: contact, isLoading } = useContactInfo();
  const settings = useSiteSettings();
  const shareImage = useShareImage();
  const whatsapp = resolveWhatsAppNumber(contact, settings.whatsappUrl);
  const [form, setForm] = useState({ name: '', message: '' });
  const [errors, setErrors] = useState<{ name?: string; message?: string }>({});
  const [opened, setOpened] = useState(false);

  const channels = [
    contact?.phone && { icon: Phone, label: 'Phone', value: contact.phone, href: `tel:${contact.phone.replace(/[^\d+]/g, '')}` },
    whatsapp && { icon: MessageCircle, label: 'WhatsApp', value: formatBdPhoneForDisplay(whatsapp), href: whatsappLink(whatsapp), external: true },
    contact?.email && { icon: Mail, label: 'Email', value: contact.email, href: `mailto:${contact.email}` },
    contact?.address && { icon: MapPin, label: 'Address', value: contact.address },
  ].filter(Boolean) as { icon: typeof Phone; label: string; value: string; href?: string; external?: boolean }[];

  const canCompose = Boolean(whatsapp || contact?.email);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!form.name.trim()) next.name = 'Enter your name';
    if (!form.message.trim()) next.message = 'Write a message';
    setErrors(next);
    if (Object.keys(next).length) return;
    const text = `Name: ${form.name.trim()}\n\n${form.message.trim()}`;
    const url = whatsapp
      ? whatsappLink(whatsapp, text)
      : `mailto:${contact!.email}?subject=${encodeURIComponent('I Mega Mart — customer message')}&body=${encodeURIComponent(text)}`;
    if (whatsapp) trackContact();
    window.open(url, whatsapp ? '_blank' : '_self', 'noopener');
    setOpened(true);
  };

  return (
    <>
      <Helmet>
        <title>Contact | I Mega Mart</title>
        <meta name="description" content="Contact I Mega Mart by phone, email or WhatsApp." />
        <link rel="canonical" href={`${SITE_ORIGIN}/contact`} />
        <meta property="og:title" content="Contact | I Mega Mart" />
        <meta property="og:description" content="Contact I Mega Mart by phone, email or WhatsApp." />
        <meta property="og:url" content={`${SITE_ORIGIN}/contact`} />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary_large_image" />
      </Helmet>
      <PolicyLayout title="Contact us">
        {isLoading ? (
          <div className="grid gap-3 sm:grid-cols-2" aria-hidden="true">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-20 rounded-card" />)}</div>
        ) : channels.length === 0 ? (
          <p className="rounded-card border border-border p-4 text-[15px] text-muted-foreground">Contact details could not be loaded right now. Please try again shortly.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {channels.map((c) => {
              const body = (
                <>
                  <c.icon className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" strokeWidth={1.6} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-sm text-muted-foreground">{c.label}</span>
                    <span className="block break-words text-[15px] font-medium text-foreground">{c.value}</span>
                  </span>
                </>
              );
              return (
                <li key={c.label}>
                  {c.href ? (
                    <a href={c.href} onClick={() => { if (c.label === 'WhatsApp') trackContact(); }} {...(c.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className="surface flex min-h-[72px] items-center gap-3 p-4 transition-colors hover:border-foreground/30">{body}</a>
                  ) : (
                    <div className="surface flex min-h-[72px] items-center gap-3 p-4">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {canCompose && (
          <form onSubmit={submit} noValidate className="surface space-y-4 p-4 md:p-6">
            <div>
              <h2>Send a message</h2>
              <p className="text-[15px] text-muted-foreground">
                {whatsapp ? 'Send opens the message in WhatsApp; send it from there.' : 'Send opens the message in your email app; send it from there.'}
              </p>
            </div>
            <div>
              <label htmlFor="contact-name" className="field-label">Your name</label>
              <input id="contact-name" autoComplete="name" value={form.name} onChange={(e) => { setForm((f) => ({ ...f, name: e.target.value })); setErrors((er) => ({ ...er, name: undefined })); }}
                aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? 'contact-name-error' : undefined} className="field-control" />
              <FieldError id="contact-name-error" message={errors.name} />
            </div>
            <div>
              <label htmlFor="contact-message" className="field-label">Message (include your order ID if you have one)</label>
              <textarea id="contact-message" rows={4} value={form.message} onChange={(e) => { setForm((f) => ({ ...f, message: e.target.value })); setErrors((er) => ({ ...er, message: undefined })); }}
                aria-invalid={errors.message ? true : undefined} aria-describedby={errors.message ? 'contact-message-error' : undefined} className="field-control resize-y" maxLength={1000} />
              <FieldError id="contact-message-error" message={errors.message} />
            </div>
            <Button type="submit" size="lg"><Send aria-hidden="true" />{whatsapp ? 'Send on WhatsApp' : 'Send by email'}</Button>
            {opened && <p role="status" className="text-[15px] text-muted-foreground">The message is open in {whatsapp ? 'WhatsApp' : 'your email app'}. Finish sending it there.</p>}
          </form>
        )}
      </PolicyLayout>
    </>
  );
}
