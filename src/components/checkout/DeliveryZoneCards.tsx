import { findArea, type DeliveryZone } from '@/lib/areas';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { cn } from '@/lib/utils';

interface DeliveryZoneCardsProps {
  idPrefix: string;
  /** Thana id, or the text the customer typed — only used to explain the match. */
  areaId: string;
  value: DeliveryZone | '';
  onChange: (zone: DeliveryZone) => void;
  /** Effective rate per zone for this order (free-delivery threshold applied). */
  charges?: { insideDhaka: number; outsideDhaka: number } | null;
  /** Zones this address cannot be charged at (a cheaper one than its thana), shown but not choosable. */
  disabledZones?: DeliveryZone[];
  invalid?: boolean;
  describedBy?: string;
}

/**
 * The two delivery zones, priced, as one list.
 *
 * Picking a thana selects one automatically, but the choice stays visible and
 * changeable: auto-detection that cannot be corrected is worse than none. The
 * line underneath says which answer produced the selection — a recognised
 * thana, or a place the customer typed and so priced by district — so a wrong
 * guess is obvious before they pay for it.
 */
export default function DeliveryZoneCards({
  idPrefix, areaId, value, onChange, charges, disabledZones = [], invalid, describedBy,
}: DeliveryZoneCardsProps) {
  const { t } = useI18n();
  const fmt = useFormat();
  const area = areaId ? findArea(areaId) : undefined;

  const zones: { id: DeliveryZone; label: string; price?: number }[] = [
    { id: 'inside_dhaka', label: t('checkout.zoneInside'), price: charges?.insideDhaka },
    { id: 'outside_dhaka', label: t('checkout.zoneOutside'), price: charges?.outsideDhaka },
  ];

  return (
    <fieldset aria-describedby={describedBy}>
      <legend className="mb-2 block text-sm font-medium text-foreground">{t('checkout.zoneHeading')}</legend>
      <div className="mgroup" aria-invalid={invalid && !value ? true : undefined}>
        {zones.map((zone) => {
          const checked = value === zone.id;
          const disabled = disabledZones.includes(zone.id);
          return (
            <label
              key={zone.id}
              htmlFor={`${idPrefix}-zone-${zone.id}`}
              className={cn('mgroup-row', checked ? 'mgroup-row-on' : disabled ? 'cursor-not-allowed opacity-50' : 'hover:bg-accent/20')}
            >
              <input
                type="radio"
                id={`${idPrefix}-zone-${zone.id}`}
                name={`${idPrefix}-zone`}
                value={zone.id}
                checked={checked}
                disabled={disabled}
                onChange={() => onChange(zone.id)}
                aria-required="true"
                aria-invalid={invalid && !value ? true : undefined}
                className="h-5 w-5 shrink-0 accent-foreground"
              />
              <span className="min-w-0 flex-1 font-medium">{zone.label}</span>
              <span className="shrink-0 text-[15px] tabular-nums text-muted-foreground">
                {typeof zone.price !== 'number'
                  ? t('checkout.deliveryUnknown')
                  : zone.price === 0 ? t('checkout.free') : fmt.price(zone.price)}
              </span>
            </label>
          );
        })}
      </div>

      {areaId && value && (
        <p className="mt-2 text-sm text-muted-foreground">
          {area
            ? t('checkout.zoneMatched', { area: area.name })
            : t('checkout.zoneByDistrict', { area: areaId })}
        </p>
      )}
    </fieldset>
  );
}
