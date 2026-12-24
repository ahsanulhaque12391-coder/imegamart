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

/** On phones, where the row is hidden, it is the gap under the banner. */
const frameClass = 'mx-auto max-w-7xl px-3 pt-3.5 sm:px-6 lg:px-8';
const rowClass = 'hidden rounded-xl border border-gray-200/80 bg-white px-6 py-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] md:block';

/**
 * One quiet line of delivery/payment facts under the banner (FIX-01 §2):
 * hairlines above and below, no box, small ink icons, max 4 items. Uses the
 * admin's trust-bar items when configured (first 4); otherwise derives items
 * only from verified settings (delivery charges that orders.php applies,
 * enabled payment methods). Never invents a claim.
 */
export default function TrustBar({ variant = 'strip' }: { variant?: 'strip' | 'mobile' }) {
  const { data: adminItems = [], isLoading: trustLoading } = useTrustBar();
  const { data: delivery, isLoading: deliveryLoading } = useDeliveryCharges();
  const { data: gateways, isSuccess: gatewaysLoaded, isLoading: gatewaysLoading } = usePaymentGateways();
  const { t } = useI18n();
  const fmt = useFormat();
  const settings = useSiteSettings();

  // Hold the line's height while its sources load, so nothing below shifts when it fills in.
  if (trustLoading || deliveryLoading || gatewaysLoading) {
    if (variant === 'mobile') return null;
    return <div className={frameClass} aria-hidden="true"><div className="hidden min-h-[61px] rounded-xl border border-gray-200/80 bg-white md:block" /></div>;
  }

  let items: Item[];
  if (adminItems.length > 0) {
    items = adminItems.slice(0, 5).map((i) => ({ icon: ICON_MAP[i.icon] || CheckCircle, text: i.text }));
  } else {
    items = [];
    if (delivery) {
      const inside = fmt.price(delivery.insideDhaka);
      const outside = fmt.price(delivery.outsideDhaka);
      // Dhaka and outside-Dhaka share one truck icon; the outside label is shorter on phones.
      items.push({
        icon: Truck,
        text: (
          <span className="flex flex-wrap justify-center gap-x-3.5">
            <span>{withAmount(t('trust.dhakaShort', { amount: inside }), inside)}</span>
            <span className="sm:hidden">{withAmount(t('trust.outsideTiny', { amount: outside }), outside)}</span>
            <span className="hidden sm:inline">{withAmount(t('trust.outsideShort', { amount: outside }), outside)}</span>
          </span>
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

  if (variant === 'mobile') {
    return (
      <section className="mx-auto max-w-7xl px-4 py-5 sm:px-6 md:hidden" aria-label={t('checkout.stepDetails')}>
        <ul className="grid grid-cols-2 gap-2.5 sm:gap-3">
          {items.map(({ icon: Icon, text }, i) => (
            <li key={i} className={`flex flex-col items-center gap-2 rounded-xl ${items.length % 2 === 1 && i === items.length - 1 ? 'col-span-2' : ''}  border border-gray-200/70 bg-white p-3 text-center shadow-[0_1px_3px_rgba(15,23,42,0.04)]`}>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Icon className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
              </span>
              <span className="min-w-0 text-[12px] font-bold leading-snug text-gray-900 sm:text-[13px]">{text}</span>
            </li>
          ))}
        </ul>
      </section>
    );
  }
  const cols = items.length >= 5 ? 'grid-cols-5' : items.length === 4 ? 'grid-cols-4' : items.length === 3 ? 'grid-cols-3' : 'grid-cols-2';
  return (
    <div className={frameClass}>
      <section className={rowClass} aria-label={t('checkout.stepDetails')}>
        <ul className={`grid ${cols} gap-4`}>
          {items.map(({ icon: Icon, text }, i) => (
            <li key={i} className="flex min-w-0 items-center justify-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
              </span>
              <span className="min-w-0 text-[13px] font-semibold leading-tight text-gray-800 lg:text-[13.5px]">{text}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
