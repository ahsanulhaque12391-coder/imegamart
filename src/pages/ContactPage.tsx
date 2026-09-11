import { Helmet } from 'react-helmet-async';
import { Phone, Mail, MapPin, MessageCircle, Send } from 'lucide-react';
import BackButton from '@/components/ui/back-button';
import { useContactInfo } from '@/hooks/useSettings';
import { Button } from '@/components/ui/button';
import { useState } from 'react';
import { z } from 'zod';
import { useShareImage } from '@/lib/shareImage';

const contactSchema = z.object({
  name: z.string().trim().min(1, 'নাম দিন').max(100),
  phone: z.string().regex(/^01[3-9]\d{8}$/, 'সঠিক ফোন নম্বর দিন'),
  email: z.string().email('সঠিক ইমেইল দিন').optional().or(z.literal('')),
  message: z.string().trim().min(1, 'মেসেজ লিখুন').max(1000),
});

export default function ContactPage() {
  const { data: contactInfo } = useContactInfo();
  const shareImage = useShareImage();
  const ci = contactInfo || { phone: '', email: '', address: '', whatsapp: '' };
  const [form, setForm] = useState({ name: '', phone: '', email: '', message: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const result = contactSchema.safeParse(form);
    if (!result.success) {
      const fieldErrors: Record<string, string> = {};
      result.error.issues.forEach(i => { fieldErrors[i.path[0] as string] = i.message; });
      setErrors(fieldErrors);
      return;
    }
    setSubmitted(true);
  };

  const contactItems = [
    { icon: Phone, label: 'ফোন', value: ci.phone, href: `tel:${ci.phone}` },
    { icon: Mail, label: 'ইমেইল', value: ci.email, href: `mailto:${ci.email}` },
    { icon: MapPin, label: 'ঠিকানা', value: ci.address },
    { icon: MessageCircle, label: 'WhatsApp', value: 'সরাসরি চ্যাট করুন', href: `https://wa.me/${ci.whatsapp}`, external: true, highlight: 'hover:border-success' },
  ];

  return (
    <>
      <Helmet>
        <title>যোগাযোগ | I Mega Mart</title>
        <meta name="description" content="I Mega Mart এ যোগাযোগ করুন। ফোন, ইমেইল, WhatsApp এ আমাদের সাথে কথা বলুন।" />
        <link rel="canonical" href="https://imegamartbd.com/contact" />
        <meta property="og:title" content="যোগাযোগ | I Mega Mart" />
        <meta property="og:description" content="I Mega Mart এ যোগাযোগ করুন। ফোন, ইমেইল, WhatsApp এ আমাদের সাথে কথা বলুন।" />
        <meta property="og:url" content="https://imegamartbd.com/contact" />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary" />
      </Helmet>
      <main className="container section-padding">
        <div className="md:hidden mb-4"><BackButton fallback="/" /></div>
        <h1 className="text-center mb-8">যোগাযোগ করুন</h1>
        <div className="grid md:grid-cols-2 gap-6 md:gap-8 max-w-4xl mx-auto">
          <div className="space-y-3">
            {contactItems.map(item => {
              const Wrapper = item.href ? 'a' : 'div';
              const wrapperProps = item.href ? { href: item.href, ...(item.external ? { target: '_blank', rel: 'noopener noreferrer' } : {}) } : {};
              return (
                <Wrapper key={item.label} {...wrapperProps}
                  className={`border rounded-xl p-4 flex items-center gap-3 transition-colors ${item.href ? 'hover:border-primary/40' : ''} ${item.highlight || ''} block`}>
                  <div className="w-10 h-10 rounded-lg bg-primary/8 flex items-center justify-center shrink-0"><item.icon className="w-[18px] h-[18px] text-primary" /></div>
                  <div><p className="text-sm font-medium">{item.label}</p><p className="text-sm text-muted-foreground">{item.value}</p></div>
                </Wrapper>
              );
            })}
          </div>
          <div className="border rounded-xl p-5">
            {submitted ? (
              <div className="text-center py-8">
                <p className="text-lg font-heading font-bold mb-2">✅ মেসেজ পাঠানো হয়েছে!</p>
                <p className="text-sm text-muted-foreground">আমরা শীঘ্রই আপনার সাথে যোগাযোগ করবো।</p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3">
                <div><label htmlFor="contact-name" className="sr-only">আপনার নাম</label><input id="contact-name" value={form.name} onChange={e => { setForm(f => ({ ...f, name: e.target.value })); setErrors(er => ({ ...er, name: '' })); }} placeholder="আপনার নাম *" className="w-full px-3.5 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all" />{errors.name && <p className="text-xs text-destructive mt-1">{errors.name}</p>}</div>
                <div><label htmlFor="contact-phone" className="sr-only">ফোন নম্বর</label><input id="contact-phone" type="tel" value={form.phone} onChange={e => { setForm(f => ({ ...f, phone: e.target.value })); setErrors(er => ({ ...er, phone: '' })); }} placeholder="ফোন নম্বর *" className="w-full px-3.5 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all" />{errors.phone && <p className="text-xs text-destructive mt-1">{errors.phone}</p>}</div>
                <div><label htmlFor="contact-email" className="sr-only">ইমেইল</label><input id="contact-email" type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} placeholder="ইমেইল (ঐচ্ছিক)" className="w-full px-3.5 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all" /></div>
                <div><label htmlFor="contact-message" className="sr-only">আপনার মেসেজ</label><textarea id="contact-message" value={form.message} onChange={e => { setForm(f => ({ ...f, message: e.target.value })); setErrors(er => ({ ...er, message: '' })); }} rows={4} placeholder="আপনার মেসেজ *" className="w-full px-3.5 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary resize-none transition-all" />{errors.message && <p className="text-xs text-destructive mt-1">{errors.message}</p>}</div>
                <Button type="submit" className="w-full h-11"><Send className="w-4 h-4 mr-2 shrink-0" /> মেসেজ পাঠান</Button>
              </form>
            )}
          </div>
        </div>
      </main>
    </>
  );
}
