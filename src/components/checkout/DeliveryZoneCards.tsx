import type { DeliveryZone } from '@/lib/districts';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { cn } from '@/lib/utils';

interface DeliveryZoneCardsProps {
  idPrefix: string;
  /** The delivery areas this address can have. */
  zones: DeliveryZone[];
  value: DeliveryZone | '';
  onChange: (zone: DeliveryZone) => void;
  /** What an area costs this order, free delivery applied; null until the rates have loaded. */
  chargeFor: (zone: DeliveryZone) => number | null;
  invalid?: boolean;
  describedBy?: string;
}

/**
 * The delivery areas, priced, as one list. A district outside Dhaka has a
 * single area, chosen already. A Dhaka customer picks the city or its sub-area,
 * because the two cost different amounts and the district cannot tell them apart.
 */
export default function DeliveryZoneCards({ idPrefix, zones, value, onChange, chargeFor, invalid, describedBy }: DeliveryZoneCardsProps) {
  const { t } = useI18n();
  const fmt = useFormat();
  const missing = invalid && !value ? true : undefined;

  return (
    <fieldset aria-describedby={describedBy}>
      <legend className="sr-only">{t('checkout.shippingMethod')}</legend>
      <div className="mgroup" aria-invalid={missing}>
        {zones.map((zone) => {
          const price = chargeFor(zone);
          return (
            <label
              key={zone}
              htmlFor={`${idPrefix}-zone-${zone}`}
              className={cn('mgroup-row', value === zone ? 'mgroup-row-on' : 'hover:bg-accent/20')}
            >
              <input
                type="radio"
                id={`${idPrefix}-zone-${zone}`}
                name={`${idPrefix}-zone`}
                value={zone}
                checked={value === zone}
                onChange={() => onChange(zone)}
                aria-required="true"
                aria-invalid={missing}
                className="h-5 w-5 shrink-0 accent-foreground"
              />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{t(`zone.${zone}`)}</span>
                {zone === 'sub_dhaka' && <span className="block text-sm text-muted-foreground">{t('zone.sub_dhaka.places')}</span>}
              </span>
              <span className="shrink-0 text-[15px] tabular-nums text-muted-foreground">
                {price === null ? t('checkout.deliveryUnknown') : price === 0 ? t('checkout.free') : fmt.price(price)}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
