import { Link } from 'react-router-dom';
import { CreditCard, RotateCcw, Truck } from 'lucide-react';
import { PaymentMethodName } from '@/components/payment/PaymentLogo';
import { availablePaymentMethods, useDeliveryCharges, usePaymentGateways } from '@/hooks/useSettings';
import { zoneRate } from '@/lib/deliveryCharge';
import { DELIVERY_ZONES } from '@/lib/districts';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { paymentMethodLabel } from '@/lib/paymentMethods';
import { useSiteSettings } from '@/lib/siteSettings';

/** Under the buttons of a product: what delivery costs, how to pay, how to return it. */
export default function DeliveryBox() {
  const { data: delivery } = useDeliveryCharges();
  const { data: gateways, isSuccess: gatewaysLoaded } = usePaymentGateways();
  const siteSettings = useSiteSettings();
  const { t } = useI18n();
  const fmt = useFormat();
  const methods = gatewaysLoaded ? availablePaymentMethods(gateways, siteSettings.payment) : [];

  return (
    <div className="divide-y divide-border rounded-card border border-border text-[15px]">
      <div className="flex gap-3 p-4">
        <Truck className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{t('product.deliveryTitle')}</p>
          {delivery ? (
            <div className="mt-1 space-y-0.5 text-foreground/85">
              {DELIVERY_ZONES.map((zone) => (
                <p key={zone} className="flex justify-between gap-3">
                  <span>{t(`zone.${zone}`)}{zone === 'sub_dhaka' && <span className="block text-sm text-muted-foreground">{t('zone.sub_dhaka.places')}</span>}</span>
                  <span className="font-medium tabular-nums">{fmt.price(zoneRate(delivery, zone))}</span>
                </p>
              ))}
              {delivery.freeDeliveryMinAmount && <p className="text-sm text-muted-foreground">{t('product.freeDelivery', { amount: fmt.price(delivery.freeDeliveryMinAmount) })}</p>}
            </div>
          ) : (
            <p className="mt-1 text-muted-foreground">{t('product.deliveryAtCheckout')}</p>
          )}
        </div>
      </div>
      {methods.length > 0 && (
        <div className="flex gap-3 p-4">
          <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div>
            <p className="font-semibold">{t('checkout.paymentMethod')}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-foreground/85">{methods.map((m) => <PaymentMethodName key={m} method={m} label={paymentMethodLabel(m, t('checkout.cod'))} />)}</div>
          </div>
        </div>
      )}
      <div className="flex gap-3 p-4">
        <RotateCcw className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div>
          <p className="font-semibold">{t('product.returnsTitle')}</p>
          <p className="mt-1 text-foreground/85">
            {t('product.returnsText')}{' '}
            <Link to="/return-policy" className="tap-safe inline-flex min-h-6 items-center font-medium text-foreground underline underline-offset-4 hover:text-brand-ink">{t('product.returnPolicyLink')}</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
