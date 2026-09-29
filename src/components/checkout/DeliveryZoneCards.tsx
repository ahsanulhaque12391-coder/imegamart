import { CheckCircle2 } from 'lucide-react';
import { findArea, type DeliveryZone } from '@/lib/areas';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { cn } from '@/lib/utils';

interface DeliveryZoneCardsProps {
  idPrefix: string;
  /** Selected area id, used only to show which thana produced the match. */
  areaId: string;
  value: DeliveryZone | '';
  onChange: (zone: DeliveryZone) => void;
  /** Effective rate per zone for this order (free-delivery threshold applied). */
  charges?: { insideDhaka: number; outsideDhaka: number } | null;
  invalid?: boolean;
  describedBy?: string;
}

/**
 * The two delivery zones as priced, tappable cards.
 *
 * Picking a thana selects one automatically, but the choice stays visible and
 * changeable: auto-detection that cannot be corrected is worse than none, and
 * the confirmation line names the thana it matched so a wrong guess is obvious
 * before the customer pays for it.
 */
export default function DeliveryZoneCards({
  idPrefix, areaId, value, onChange, charges, invalid, describedBy,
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
      <legend className="field-label">{t('checkout.zoneHeading')}</legend>
      <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
        {zones.map((zone) => {
          const checked = value === zone.id;
          return (
            <label
              key={zone.id}
              htmlFor={`${idPrefix}-zone-${zone.id}`}
              className={cn(
                'flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors',
                checked ? 'border-foreground bg-accent/40' : 'border-border hover:bg-accent/20',
                invalid && !value && 'border-destructive/60',
              )}
            >
              <span className="min-w-0">
                <span className="block font-semibold">{zone.label}</span>
                <span className="block text-sm tabular-nums text-muted-foreground">
                  {typeof zone.price !== 'number'
                    ? t('checkout.deliveryUnknown')
                    : zone.price === 0 ? t('checkout.free') : fmt.price(zone.price)}
                </span>
              </span>
              <input
                type="radio"
                id={`${idPrefix}-zone-${zone.id}`}
                name={`${idPrefix}-zone`}
                value={zone.id}
                checked={checked}
                onChange={() => onChange(zone.id)}
                aria-required="true"
                aria-invalid={invalid && !value ? true : undefined}
                className="h-5 w-5 shrink-0 accent-foreground"
              />
            </label>
          );
        })}
      </div>

      {area && value && (
        <p className="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
          {t('checkout.zoneMatched', { area: area.nameBn })}
        </p>
      )}
    </fieldset>
  );
}
