import type { FC, ReactNode } from 'react';
import { Star, Truck, Shield, Clock, Heart, Award, Gift, Zap, Package, ShieldCheck, BadgeCheck, Headphones, CreditCard, RefreshCw, ThumbsUp, CheckCircle, Lock, Banknote } from 'lucide-react';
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

interface Item { icon: FC<LucideProps>; text: ReactNode; /** Hidden on phones (max 3 items there). */ desktopOnly?: boolean }

/** Bold the amount inside a translated label, e.g. "ঢাকা ৳70" → ঢাকা <b>৳70</b>. */
function withAmount(text: string, amount: string): ReactNode {
  const i = text.indexOf(amount);
  if (i < 0) return text;
  return <>{text.slice(0, i)}<b className="font-semibold">{amount}</b>{text.slice(i + amount.length)}</>;
}

/**
 * One quiet line of delivery/payment facts under the banner (FIX-01 §2):
 * hairlines above and below, no box, small ink icons, max 4 items. Uses the
 * admin's trust-bar items when configured (first 4); otherwise derives items
 * only from verified settings (delivery charges that orders.php applies,
 * enabled payment methods). Never invents a claim.
 */
const rowClass = '-mx-4 flex items-center gap-[22px] overflow-x-auto whitespace-nowrap border-y border-border px-4 py-3 text-[13.5px] text-foreground scrollbar-hide md:mx-0 md:px-0';

export default function TrustBar() {
  const { data: adminItems = [], isLoading: trustLoading } = useTrustBar();
  const { data: delivery, isLoading: deliveryLoading } = useDeliveryCharges();
  const { data: gateways, isSuccess: gatewaysLoaded, isLoading: gatewaysLoading } = usePaymentGateways();
  const { t } = useI18n();
  const fmt = useFormat();
  const settings = useSiteSettings();

  // Hold the line's height while its sources load, so nothing below shifts when it fills in.
  if (trustLoading || deliveryLoading || gatewaysLoading) {
    return <div className="container pt-3" aria-hidden="true"><div className={`${rowClass} min-h-[45px]`} /></div>;
  }

  let items: Item[];
  if (adminItems.length > 0) {
    items = adminItems.slice(0, 4).map((i) => ({ icon: ICON_MAP[i.icon] || CheckCircle, text: i.text }));
  } else {
    items = [];
    if (delivery) {
      const inside = fmt.price(delivery.insideDhaka);
      const outside = fmt.price(delivery.outsideDhaka);
      // Dhaka and outside-Dhaka share one truck icon; the outside label is shorter on phones.
      items.push({
        icon: Truck,
        text: (
          <>
            <span>{withAmount(t('trust.dhakaShort', { amount: inside }), inside)}</span>
            <span className="ml-3.5 sm:hidden">{withAmount(t('trust.outsideTiny', { amount: outside }), outside)}</span>
            <span className="ml-3.5 hidden sm:inline">{withAmount(t('trust.outsideShort', { amount: outside }), outside)}</span>
          </>
        ),
      });
      if (delivery.freeDeliveryMinAmount) {
        const min = fmt.price(delivery.freeDeliveryMinAmount);
        items.push({ icon: Gift, text: withAmount(t('trust.freeOverShort', { amount: min }), min), desktopOnly: true });
      }
    }
    if (gatewaysLoaded) {
      const methods = availablePaymentMethods(gateways, settings.payment);
      if (methods.includes('cod')) items.push({ icon: ShieldCheck, text: t('trust.codShort') });
      else if (methods.includes('bkash')) items.push({ icon: CreditCard, text: t('trust.bkash') });
    }
  }

  if (items.length === 0) return null;

  return (
    <section className="container pt-3" aria-label={t('checkout.stepDetails')}>
      <ul className={rowClass}>
        {items.map(({ icon: Icon, text, desktopOnly }, i) => (
          <li key={i} className={`${desktopOnly ? 'hidden sm:flex' : 'flex'} shrink-0 items-center gap-2`}>
            <Icon className="h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span>{text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
