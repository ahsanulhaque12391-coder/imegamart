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
 *
 * White strip, hairline top and bottom, icon in a 40px soft-red tile beside a
 * 15px label; 2-up on phones, 4-up on desktop (reference-desktop.png).
 */
const stripClass = 'grid grid-cols-2 gap-x-4 gap-y-3 rounded-card border border-border bg-card px-4 py-3 md:grid-cols-4 md:px-5';

export default function TrustBar() {
  const { data: adminItems = [], isLoading: trustLoading } = useTrustBar();
  const { data: delivery, isLoading: deliveryLoading } = useDeliveryCharges();
  const { data: gateways, isSuccess: gatewaysLoaded, isLoading: gatewaysLoading } = usePaymentGateways();
  const { t } = useI18n();
  const fmt = useFormat();
  const settings = useSiteSettings();

  // Hold the strip's height while its sources load, so nothing below shifts when it fills in.
  if (trustLoading || deliveryLoading || gatewaysLoading) {
    return <div className="container pt-3" aria-hidden="true"><div className={`${stripClass} min-h-[66px] animate-pulse`} /></div>;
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
          <li key={text} className="flex min-w-0 items-center gap-3 text-[15px] font-medium text-foreground">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
              <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            {href ? <Link to={href} className="tap-safe inline-flex min-h-6 items-center underline-offset-4 hover:underline">{text}</Link> : <span className="min-w-0">{text}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
