import { Link } from 'react-router-dom';
import { Phone, Mail, MapPin, ChevronRight, Facebook, Instagram, Youtube } from 'lucide-react';
import { useContactInfo } from '@/hooks/useSettings';
import { useSiteSettings } from '@/lib/siteSettings';
import { useI18n } from '@/lib/i18n';
import SiteLogo from '@/components/layout/SiteLogo';
import bkashIcon from '@/assets/bkash.webp';
import nagadIcon from '@/assets/nagad.webp';

export default function Footer() {
  const { data: contactInfo } = useContactInfo();
  const settings = useSiteSettings();
  const { t } = useI18n();

  const quickLinks = [
    { label: t('nav.home'), href: '/' }, { label: t('nav.shop'), href: '/shop' },
    { label: t('nav.contact'), href: '/contact' }, { label: 'অর্ডার ট্র্যাক', href: '/track-order' },
    { label: t('nav.faq'), href: '/faq' },
  ];
  const policies = [
    { label: t('footer.shippingPolicy'), href: '/shipping-policy' },
    { label: t('footer.returnPolicy'), href: '/return-policy' },
    { label: t('footer.refundPolicy'), href: '/refund-policy' },
  ];

  const ci = contactInfo || { phone: '', email: '', address: '', whatsapp: '' };

  const socialIcons = { facebook: Facebook, instagram: Instagram, youtube: Youtube } as const;
  const socialLabels = { facebook: 'Facebook', instagram: 'Instagram', youtube: 'YouTube' } as const;
  const visibleSocials = (settings.socialLinks || []).filter(s => s.enabled && s.url.trim());

  return (
    <footer className="bg-foreground text-background/90 pb-20 md:pb-0 min-h-[320px] md:min-h-[400px]" style={{ contentVisibility: 'auto', containIntrinsicSize: '0 400px' }}>
      <div className="container py-16 md:py-24">
        {/* Mobile logo */}
        <div className="mb-10 md:hidden">
          <SiteLogo
            alt={settings.siteName}
            className="h-auto w-auto max-h-9 max-w-[160px] object-contain object-left brightness-0 invert mb-4"
          />
          <p className="text-xs text-background/30 leading-relaxed max-w-[260px] mb-4">{t('footer.tagline')}</p>
          {visibleSocials.length > 0 && (
            <div className="flex items-center gap-2.5">
              {visibleSocials.map(s => {
                const Icon = socialIcons[s.platform];
                return (
                  <a
                    key={s.platform}
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={socialLabels[s.platform]}
                    className="w-9 h-9 rounded-full bg-background/6 flex items-center justify-center text-background/50 hover:bg-background/15 hover:text-background transition-colors"
                  >
                    <Icon className="w-4 h-4" />
                  </a>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-x-8 gap-y-12 md:grid-cols-4 md:gap-16">
          {/* Desktop logo */}
          <div className="hidden md:block">
            <SiteLogo
              alt={settings.siteName}
              className="h-auto w-auto max-h-10 max-w-[200px] object-contain object-left brightness-0 invert mb-5"
            />
            <p className="text-sm text-background/35 leading-relaxed mb-5">{t('footer.tagline')}</p>
            {visibleSocials.length > 0 && (
              <div className="flex items-center gap-2.5">
                {visibleSocials.map(s => {
                  const Icon = socialIcons[s.platform];
                  return (
                    <a
                      key={s.platform}
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={socialLabels[s.platform]}
                      className="w-9 h-9 rounded-full bg-background/6 flex items-center justify-center text-background/50 hover:bg-background/15 hover:text-background transition-colors"
                    >
                      <Icon className="w-4 h-4" />
                    </a>
                  );
                })}
              </div>
            )}
          </div>

          {/* Quick Links */}
          <div>
            <h4 className="font-heading font-bold text-[10px] md:text-xs mb-6 md:mb-8 text-background/40 uppercase tracking-[0.2em]">{t('footer.quickLinks')}</h4>
            <ul className="space-y-4">
              {quickLinks.map(l => (
                <li key={l.href}>
                  <Link to={l.href} className="inline-flex items-center gap-2 text-xs md:text-sm text-background/35 hover:text-background transition-colors duration-500">
                    <ChevronRight className="w-3 h-3 md:hidden shrink-0 opacity-30" />{l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Policies */}
          <div>
            <h4 className="font-heading font-bold text-[10px] md:text-xs mb-6 md:mb-8 text-background/40 uppercase tracking-[0.2em]">{t('footer.policies')}</h4>
            <ul className="space-y-4">
              {policies.map(l => (
                <li key={l.href}>
                  <Link to={l.href} className="inline-flex items-center gap-2 text-xs md:text-sm text-background/35 hover:text-background transition-colors duration-500">
                    <ChevronRight className="w-3 h-3 md:hidden shrink-0 opacity-30" />{l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Contact */}
          <div className="col-span-2 md:col-span-1">
            <h4 className="font-heading font-bold text-[10px] md:text-xs mb-6 md:mb-8 text-background/40 uppercase tracking-[0.2em]">{t('footer.contact')}</h4>
            <ul className="space-y-5">
              <li>
                <a href={`tel:${ci.phone}`} className="inline-flex items-center gap-4 text-xs md:text-sm text-background/35 hover:text-background transition-colors duration-500">
                  <div className="w-10 h-10 rounded-full bg-background/6 flex items-center justify-center shrink-0">
                    <Phone className="w-4 h-4" />
                  </div>
                  {ci.phone}
                </a>
              </li>
              <li>
                <a href={`mailto:${ci.email}`} className="inline-flex items-center gap-4 text-xs md:text-sm text-background/35 hover:text-background transition-colors duration-500">
                  <div className="w-10 h-10 rounded-full bg-background/6 flex items-center justify-center shrink-0">
                    <Mail className="w-4 h-4" />
                  </div>
                  {ci.email}
                </a>
              </li>
              <li className="inline-flex items-center gap-4 text-xs md:text-sm text-background/35">
                <div className="w-10 h-10 rounded-full bg-background/6 flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4" />
                </div>
                {ci.address}
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom bar */}
        <div className="border-t border-background/5 mt-16 md:mt-20 pt-8 flex flex-col md:flex-row items-center justify-between gap-5">
          <div className="flex items-center gap-3">
            <span className="text-[10px] md:text-xs text-background/25">{t('footer.payment')}</span>
            <div className="flex items-center gap-2.5">
              <span className="text-[10px] md:text-xs font-medium px-3.5 py-2 rounded-full bg-background/5 text-background/40">💵 COD</span>
              <span className="inline-flex items-center gap-1.5 text-[10px] md:text-xs font-medium px-3.5 py-2 rounded-full bg-background/5 text-background/40">
                <img src={bkashIcon} alt="bKash" className="w-4 h-4 object-contain" loading="lazy" width="16" height="16" /> bKash
              </span>
              <span className="inline-flex items-center gap-1.5 text-[10px] md:text-xs font-medium px-3.5 py-2 rounded-full bg-background/5 text-background/40">
                <img src={nagadIcon} alt="Nagad" className="w-4 h-4 object-contain" loading="lazy" width="16" height="16" /> Nagad
              </span>
            </div>
          </div>
          <p className="text-[10px] md:text-xs text-background/15">© 2026 {settings.siteName}. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}
