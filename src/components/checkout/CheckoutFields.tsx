import { AlertCircle, Banknote } from 'lucide-react';
import { ALL_DISTRICTS, isDhakaDistrict } from '@/lib/districts';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { cn } from '@/lib/utils';
import { normalizeBdPhone, BD_MOBILE_RE, type CheckoutDraft } from '@/lib/checkoutDraft';
import type { PaymentMethodId } from '@/hooks/useSettings';
import bkashIcon from '@/assets/bkash.webp';
import nagadIcon from '@/assets/nagad.webp';

export type FieldErrors = Partial<Record<keyof CheckoutDraft, string>>;
export const FIELD_ORDER: (keyof CheckoutDraft)[] = ['name', 'phone', 'district', 'address'];

/** Same rules as before (and as orders.php): name, BD mobile 01[3-9]XXXXXXXX, district, address. */
export function validateDelivery(form: CheckoutDraft, t: (k: string) => string): FieldErrors {
  const e: FieldErrors = {};
  const name = form.name.trim();
  if (!name || name.length > 100) e.name = t('error.nameRequired');
  if (!BD_MOBILE_RE.test(normalizeBdPhone(form.phone))) e.phone = t('error.phoneInvalid');
  if (!form.district || !ALL_DISTRICTS.includes(form.district)) e.district = t('error.districtRequired');
  const address = form.address.trim();
  if (!address || address.length > 500) e.address = t('error.addressRequired');
  return e;
}

/** Backend messages in Bangla are shown as-is; technical English errors get a friendly Bangla message. */
export function friendlyOrderError(message: string | undefined, t: (k: string) => string): string {
  return message && /[ঀ-৿]/.test(message) ? message : t('error.orderFailed');
}

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="field-error">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      {message}
    </p>
  );
}

interface DeliveryFieldsProps {
  idPrefix: string;
  form: CheckoutDraft;
  errors: FieldErrors;
  onChange: (field: keyof CheckoutDraft, value: string) => void;
  onFocus?: () => void;
}

export function DeliveryFields({ idPrefix, form, errors, onChange, onFocus }: DeliveryFieldsProps) {
  const { t } = useI18n();
  const id = (f: string) => `${idPrefix}-${f}`;
  const describedBy = (f: keyof CheckoutDraft, hasHint = false) =>
    [hasHint ? id(`${f}-hint`) : '', errors[f] ? id(`${f}-error`) : ''].filter(Boolean).join(' ') || undefined;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <label htmlFor={id('name')} className="field-label">{t('checkout.nameLabel')}</label>
        <input
          id={id('name')} name="name" autoComplete="name" enterKeyHint="next" maxLength={100}
          value={form.name} onChange={(e) => onChange('name', e.target.value)} onFocus={onFocus}
          aria-required="true" aria-invalid={errors.name ? true : undefined} aria-describedby={describedBy('name')}
          className="field-control"
        />
        <FieldError id={id('name-error')} message={errors.name} />
      </div>

      <div>
        <label htmlFor={id('phone')} className="field-label">{t('checkout.phoneLabel')}</label>
        <input
          id={id('phone')} name="tel" type="tel" inputMode="tel" autoComplete="tel" enterKeyHint="next" maxLength={20}
          placeholder="01XXXXXXXXX"
          value={form.phone} onChange={(e) => onChange('phone', e.target.value)} onFocus={onFocus}
          aria-required="true" aria-invalid={errors.phone ? true : undefined} aria-describedby={describedBy('phone', true)}
          className="field-control tabular-nums"
        />
        {!errors.phone && <p id={id('phone-hint')} className="field-hint">{t('checkout.phoneHint')}</p>}
        <FieldError id={id('phone-error')} message={errors.phone} />
      </div>

      <div className="sm:col-span-2">
        <label htmlFor={id('district')} className="field-label">{t('checkout.districtLabel')}</label>
        <select
          id={id('district')} name="district" autoComplete="address-level2"
          value={form.district} onChange={(e) => onChange('district', e.target.value)} onFocus={onFocus}
          aria-required="true" aria-invalid={errors.district ? true : undefined} aria-describedby={describedBy('district')}
          className="field-control appearance-auto"
        >
          <option value="">{t('checkout.selectDistrict')}</option>
          {ALL_DISTRICTS.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <FieldError id={id('district-error')} message={errors.district} />
      </div>

      <div className="sm:col-span-2">
        <label htmlFor={id('address')} className="field-label">{t('checkout.addressLabel')}</label>
        <textarea
          id={id('address')} name="street-address" autoComplete="street-address" rows={3} maxLength={500}
          value={form.address} onChange={(e) => onChange('address', e.target.value)} onFocus={onFocus}
          aria-required="true" aria-invalid={errors.address ? true : undefined} aria-describedby={describedBy('address', true)}
          className="field-control resize-y"
        />
        {!errors.address && <p id={id('address-hint')} className="field-hint">{t('checkout.addressHint')}</p>}
        <FieldError id={id('address-error')} message={errors.address} />
      </div>
    </div>
  );
}

interface PaymentMethodPickerProps {
  name: string;
  methods: PaymentMethodId[];
  value: PaymentMethodId;
  onChange: (m: PaymentMethodId) => void;
  codBlocked: boolean;
}

/** Native radio inputs (keyboard + screen-reader friendly) styled as 56px option rows. */
export function PaymentMethodPicker({ name, methods, value, onChange, codBlocked }: PaymentMethodPickerProps) {
  const { t } = useI18n();
  const meta: Record<PaymentMethodId, { label: string; desc: string; icon: JSX.Element }> = {
    cod: { label: t('checkout.cod'), desc: t('checkout.codDesc'), icon: <Banknote className="h-6 w-6 text-foreground/80" aria-hidden="true" /> },
    bkash: { label: 'bKash', desc: t('checkout.bkashDesc'), icon: <img src={bkashIcon} alt="" width={28} height={28} className="h-7 w-7 object-contain" /> },
    nagad: { label: 'Nagad', desc: t('checkout.nagadDesc'), icon: <img src={nagadIcon} alt="" width={28} height={28} className="h-7 w-7 object-contain" /> },
  };

  return (
    <fieldset>
      <legend className="sr-only">{t('checkout.paymentMethod')}</legend>
      <div className="grid gap-2">
        {methods.map((m) => {
          const disabled = m === 'cod' && codBlocked;
          const selected = value === m;
          return (
            <label
              key={m}
              className={cn(
                'flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border bg-background px-3.5 py-3 transition-colors',
                selected ? 'border-foreground ring-1 ring-foreground' : 'border-input hover:border-foreground/40',
                disabled && 'cursor-not-allowed opacity-50',
              )}
            >
              <input type="radio" name={name} value={m} checked={selected} disabled={disabled} onChange={() => onChange(m)} className="h-5 w-5 shrink-0 accent-primary" />
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center">{meta[m].icon}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-foreground">{meta[m].label}</span>
                <span className="block text-sm text-muted-foreground">{meta[m].desc}</span>
              </span>
            </label>
          );
        })}
      </div>
      {codBlocked && methods.includes('cod') && <p className="field-error">{t('checkout.codBlocked')}</p>}
    </fieldset>
  );
}

interface OrderTotalsProps {
  subtotal: number;
  discount?: number;
  delivery: number | null;
  district: string;
  deliveryKnown: boolean;
  className?: string;
}

/** Amount payable = subtotal − discount + delivery; labelled "excl. delivery" until delivery is known. */
export function payableAmount({ subtotal, discount = 0, delivery, district, deliveryKnown }: OrderTotalsProps) {
  const includesDelivery = Boolean(district) && deliveryKnown && delivery !== null;
  return { includesDelivery, amount: Math.max(0, subtotal - discount + (includesDelivery ? (delivery as number) : 0)) };
}

export function OrderTotals(props: OrderTotalsProps) {
  const { subtotal, discount = 0, delivery, district, deliveryKnown, className } = props;
  const { t } = useI18n();
  const fmt = useFormat();
  const { includesDelivery, amount } = payableAmount(props);

  const deliveryLabel = district ? (isDhakaDistrict(district) ? t('checkout.deliveryDhaka') : t('checkout.deliveryOutside')) : t('checkout.delivery');
  const deliveryValue = !district
    ? t('checkout.deliveryPending')
    : !deliveryKnown || delivery === null
      ? t('checkout.deliveryUnknown')
      : delivery === 0 ? t('checkout.free') : fmt.price(delivery);

  return (
    <dl className={cn('space-y-2 text-[15px]', className)}>
      <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{t('checkout.subtotal')}</dt><dd className="font-medium tabular-nums">{fmt.price(subtotal)}</dd></div>
      {discount > 0 && (
        <div className="flex justify-between gap-4 text-success"><dt>{t('checkout.discount')}</dt><dd className="font-medium tabular-nums">−{fmt.price(discount)}</dd></div>
      )}
      <div className="flex justify-between gap-4">
        <dt className="text-muted-foreground">{deliveryLabel}</dt>
        <dd className={cn('text-right font-medium', typeof delivery === 'number' && district && deliveryKnown ? 'tabular-nums' : 'text-muted-foreground')}>{deliveryValue}</dd>
      </div>
      <div className="flex items-baseline justify-between gap-4 border-t border-border pt-3">
        <dt className="font-semibold text-foreground">{includesDelivery ? t('checkout.total') : t('checkout.totalExclDelivery')}</dt>
        <dd className="text-xl font-bold tabular-nums text-foreground">{fmt.price(amount)}</dd>
      </div>
    </dl>
  );
}
