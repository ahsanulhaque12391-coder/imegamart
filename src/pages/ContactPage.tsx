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
    contact?.phone && { icon: Phone, label: 'ফোন', value: contact.phone, href: `tel:${contact.phone.replace(/[^\d+]/g, '')}` },
    whatsapp && { icon: MessageCircle, label: 'WhatsApp', value: formatBdPhoneForDisplay(whatsapp), href: whatsappLink(whatsapp), external: true },
    contact?.email && { icon: Mail, label: 'ইমেইল', value: contact.email, href: `mailto:${contact.email}` },
    contact?.address && { icon: MapPin, label: 'ঠিকানা', value: contact.address },
  ].filter(Boolean) as { icon: typeof Phone; label: string; value: string; href?: string; external?: boolean }[];

  const canCompose = Boolean(whatsapp || contact?.email);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!form.name.trim()) next.name = 'আপনার নাম লিখুন';
    if (!form.message.trim()) next.message = 'বার্তা লিখুন';
    setErrors(next);
    if (Object.keys(next).length) return;
    const text = `নাম: ${form.name.trim()}\n\n${form.message.trim()}`;
    const url = whatsapp
      ? whatsappLink(whatsapp, text)
      : `mailto:${contact!.email}?subject=${encodeURIComponent('I Mega Mart — গ্রাহক বার্তা')}&body=${encodeURIComponent(text)}`;
    window.open(url, whatsapp ? '_blank' : '_self', 'noopener');
    setOpened(true);
  };

  return (
    <>
      <Helmet>
        <title>যোগাযোগ | I Mega Mart</title>
        <meta name="description" content="I Mega Mart এ যোগাযোগ করুন। ফোন, ইমেইল, WhatsApp এ আমাদের সাথে কথা বলুন।" />
        <link rel="canonical" href={`${SITE_ORIGIN}/contact`} />
        <meta property="og:title" content="যোগাযোগ | I Mega Mart" />
        <meta property="og:description" content="I Mega Mart এ যোগাযোগ করুন। ফোন, ইমেইল, WhatsApp এ আমাদের সাথে কথা বলুন।" />
        <meta property="og:url" content={`${SITE_ORIGIN}/contact`} />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary" />
      </Helmet>
      <PolicyLayout title="যোগাযোগ করুন">
        {isLoading ? (
          <div className="grid gap-3 sm:grid-cols-2" aria-hidden="true">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-20 rounded-xl" />)}</div>
        ) : channels.length === 0 ? (
          <p className="rounded-xl border border-border p-4 text-[15px] text-muted-foreground">যোগাযোগের তথ্য এই মুহূর্তে লোড করা যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {channels.map((c) => {
              const body = (
                <>
                  <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground/80"><c.icon className="h-5 w-5" aria-hidden="true" /></span>
                  <span className="min-w-0">
                    <span className="block text-sm text-muted-foreground">{c.label}</span>
                    <span className="block break-words text-[15px] font-medium text-foreground">{c.value}</span>
                  </span>
                </>
              );
              return (
                <li key={c.label}>
                  {c.href ? (
                    <a href={c.href} {...(c.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className="surface flex min-h-[72px] items-center gap-3 p-4 transition-colors hover:border-foreground/30">{body}</a>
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
              <h2>বার্তা লিখুন</h2>
              <p className="text-[15px] text-muted-foreground">
                {whatsapp ? 'পাঠান চাপলে বার্তাটি WhatsApp-এ খুলবে; সেখানে পাঠাতে হবে।' : 'পাঠান চাপলে বার্তাটি আপনার ইমেইল অ্যাপে খুলবে; সেখানে পাঠাতে হবে।'}
              </p>
            </div>
            <div>
              <label htmlFor="contact-name" className="field-label">আপনার নাম</label>
              <input id="contact-name" autoComplete="name" value={form.name} onChange={(e) => { setForm((f) => ({ ...f, name: e.target.value })); setErrors((er) => ({ ...er, name: undefined })); }}
                aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? 'contact-name-error' : undefined} className="field-control" />
              <FieldError id="contact-name-error" message={errors.name} />
            </div>
            <div>
              <label htmlFor="contact-message" className="field-label">বার্তা (অর্ডার আইডি থাকলে লিখুন)</label>
              <textarea id="contact-message" rows={4} value={form.message} onChange={(e) => { setForm((f) => ({ ...f, message: e.target.value })); setErrors((er) => ({ ...er, message: undefined })); }}
                aria-invalid={errors.message ? true : undefined} aria-describedby={errors.message ? 'contact-message-error' : undefined} className="field-control resize-y" maxLength={1000} />
              <FieldError id="contact-message-error" message={errors.message} />
            </div>
            <Button type="submit" size="lg"><Send aria-hidden="true" />{whatsapp ? 'WhatsApp-এ পাঠান' : 'ইমেইলে পাঠান'}</Button>
            {opened && <p role="status" className="text-[15px] text-muted-foreground">বার্তাটি {whatsapp ? 'WhatsApp' : 'ইমেইল অ্যাপ'}-এ খোলা হয়েছে। সেখান থেকে পাঠানো সম্পন্ন করুন।</p>}
          </form>
        )}
      </PolicyLayout>
    </>
  );
}
