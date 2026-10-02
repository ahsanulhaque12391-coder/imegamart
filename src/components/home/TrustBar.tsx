import type { FC } from 'react';
import { Link } from 'react-router-dom';
import { Star, Truck, Shield, Clock, Heart, Award, Gift, Zap, Package, ShieldCheck, BadgeCheck, Headphones, CreditCard, RefreshCw, ThumbsUp, CheckCircle, Lock, Banknote, MapPin } from 'lucide-react';
import type { LucideProps } from 'lucide-react';
import { useTrustBar, useDeliveryCharges, usePaymentGateways, availablePaymentMethods } from '@/hooks/useSettings';
import { useSiteSettings } from '@/lib/siteSettings';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';

// Icons the admin trust-bar editor offers (admin → Content → Trust bar).
const ICON_MAP: Record<string, FC<LucideProps>> = {
  Star, Truck, Shield, Clock, Heart, Award, Gift, Zap, Package, ShieldCheck,
  BadgeCheck, Headphones, CreditCard, RefreshCw, ThumbsUp, CheckCircle, Lock, Banknote,
};

interface Item { icon: FC<LucideProps>; text: string; href?: string }

/**
 * Compact delivery/payment facts under the hero. Uses the admin's trust-bar
 * items when configured; otherwise derives items only from verified settings
 * (delivery charges that orders.php applies, enabled payment methods).
 */
const stripClass = 'flex min-h-[50px] items-center gap-x-6 overflow-x-auto rounded-xl border border-border px-4 py-3 scrollbar-hide xl:justify-center';

export default function TrustBar() {
  const { data: adminItems = [], isLoading: trustLoading } = useTrustBar();
  const { data: delivery, isLoading: deliveryLoading } = useDeliveryCharges();
  const { data: gateways, isSuccess: gatewaysLoaded, isLoading: gatewaysLoading } = usePaymentGateways();
  const { t } = useI18n();
  const fmt = useFormat();
  const settings = useSiteSettings();

  // Hold the strip's one-line height while its sources load, so nothing below shifts when it fills in.
  if (trustLoading || deliveryLoading || gatewaysLoading) {
    return <div className="container pt-3" aria-hidden="true"><div className={`${stripClass} animate-pulse bg-secondary/60`} /></div>;
  }

  let items: Item[];
  if (adminItems.length > 0) {
    items = adminItems.map((i) => ({ icon: ICON_MAP[i.icon] || CheckCircle, text: i.text }));
  } else {
    items = [];
    if (delivery) {
      items.push({ icon: Truck, text: t('trust.dhaka', { amount: fmt.price(delivery.insideDhaka) }) });
      items.push({ icon: MapPin, text: t('trust.outside', { amount: fmt.price(delivery.outsideDhaka) }) });
      if (delivery.freeDeliveryMinAmount) items.push({ icon: Gift, text: t('trust.freeOver', { amount: fmt.price(delivery.freeDeliveryMinAmount) }) });
    }
    if (gatewaysLoaded) {
      const methods = availablePaymentMethods(gateways, settings.payment);
      if (methods.includes('cod')) items.push({ icon: Banknote, text: t('trust.cod') });
      else if (methods.includes('bkash')) items.push({ icon: CreditCard, text: t('trust.bkash') });
    }
    if (items.length > 0) items.push({ icon: Package, text: t('trust.track'), href: '/track-order' });
  }

  if (items.length === 0) return null;

  return (
    <section className="container pt-3" aria-label={t('checkout.stepDetails')}>
      <ul className={stripClass}>
        {items.map(({ icon: Icon, text, href }) => (
          <li key={text} className="flex shrink-0 items-center gap-2 text-sm font-medium text-foreground">
            <Icon className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />
            {href ? <Link to={href} className="tap-safe inline-flex min-h-6 items-center underline-offset-4 hover:underline">{text}</Link> : text}
          </li>
        ))}
      </ul>
    </section>
  );
}
