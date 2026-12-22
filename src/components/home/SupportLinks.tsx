import { Link } from 'react-router-dom';
import { PackageSearch, Truck, RotateCcw, MessageCircle, ChevronRight } from 'lucide-react';
import { useDeliveryCharges, useContactInfo } from '@/hooks/useSettings';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { zonesForDistrict } from '@/lib/districts';
import { zoneRate } from '@/lib/deliveryCharge';
import SectionHeader from '@/components/common/SectionHeader';

/** Practical help and policy links. Figures come from settings; nothing else is claimed. */
export default function SupportLinks() {
  const { data: delivery } = useDeliveryCharges();
  const { data: contact } = useContactInfo();
  const { t } = useI18n();
  const fmt = useFormat();

  const items = [
    { icon: PackageSearch, title: t('support.track'), desc: t('support.trackDesc'), href: '/track-order' },
    {
      icon: Truck,
      title: t('support.delivery'),
      desc: delivery
        ? zonesForDistrict('').map((zone) => `${t(`zone.${zone}`)} ${fmt.price(zoneRate(delivery, zone))}`).join(' · ')
        : t('support.deliveryDesc'),
      href: '/shipping-policy',
    },
    { icon: RotateCcw, title: t('support.returns'), desc: t('support.returnsDesc'), href: '/return-policy' },
    { icon: MessageCircle, title: t('support.contact'), desc: contact?.phone || t('support.contactDesc'), href: '/contact' },
  ];

  return (
    <section className="container section" aria-labelledby="home-support">
      <SectionHeader id="home-support" title={t('home.supportTitle')} />
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {items.map(({ icon: Icon, title, desc, href }) => (
          <li key={href}>
            <Link to={href} className="surface flex h-full min-h-[76px] items-center gap-3 p-4 transition-colors hover:border-foreground/30">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground/80">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-foreground">{title}</span>
                <span className="block text-sm text-muted-foreground">{desc}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
