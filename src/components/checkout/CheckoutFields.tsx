import { AlertCircle, Banknote, Copy } from 'lucide-react';
import { findArea, type Area, type DeliveryZone } from '@/lib/areas';
import AreaCombobox from '@/components/checkout/AreaCombobox';
import DeliveryZoneCards from '@/components/checkout/DeliveryZoneCards';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { cn } from '@/lib/utils';
import { type CheckoutDraft } from '@/lib/checkoutDraft';
import { normalizeBdPhone, BD_MOBILE_RE, evaluatePhoneField, PHONE_FORMAT_MESSAGE } from '@/lib/phone';
import { Button } from '@/components/ui/button';
import {
  TXN_ID_RE, normalizeTxnId, walletLabel, walletNumber, walletSendAmount,
  type PaymentMethodId, type PaymentOption, type WalletMethodId,
} from '@/lib/paymentMethods';
import type { PaymentSettings } from '@/lib/siteSettings';
import { PaymentLogo } from '@/components/payment/PaymentLogo';

export type FieldErrors = Partial<Record<keyof CheckoutDraft, string>>;
export const FIELD_ORDER: (keyof CheckoutDraft)[] = ['name', 'phone', 'address', 'area', 'zone'];

/** Same rules as before (and as orders.php): name, BD mobile 01[3-9]XXXXXXXX, district, address. */
export function validateDelivery(form: CheckoutDraft, t: (k: string) => string): FieldErrors {
  const e: FieldErrors = {};
  const name = form.name.trim();
  if (!name || name.length > 100) e.name = t('error.nameRequired');
  // Same wording the PHP gate returns, so a server rejection reads identically.
  const phoneVerdict = evaluatePhoneField(form.phone, true);
  if (phoneVerdict.verdict !== 'ok') e.phone = phoneVerdict.message || PHONE_FORMAT_MESSAGE;
  const address = form.address.trim();
  if (!address || address.length > 500) e.address = t('error.addressRequired');
  // The thana must be a row we recognise: free text cannot price a delivery,
  // and order_pricing.php would silently fall back to the outside-Dhaka rate.
  if (!form.area || !findArea(form.area)) e.area = t('error.areaRequired');
  if (form.zone !== 'inside_dhaka' && form.zone !== 'outside_dhaka') e.zone = t('error.zoneRequired');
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
  /** Fired when the phone field loses focus, so a complete entry can be judged. */
  onPhoneBlur?: () => void;
  /** A thana was chosen: sets area, district and the auto-detected zone. */
  onAreaSelect: (area: Area) => void;
  /** The thana field was edited away from its selection. */
  onAreaClear: () => void;
  /** The customer overrode the auto-detected zone. */
  onZoneChange: (zone: DeliveryZone) => void;
  /** Live rates, so each zone card shows what it actually costs. */
  deliveryCharges?: { insideDhaka: number; outsideDhaka: number } | null;
}

export function DeliveryFields({
  idPrefix, form, errors, onChange, onFocus, onPhoneBlur,
  onAreaSelect, onAreaClear, onZoneChange, deliveryCharges,
}: DeliveryFieldsProps) {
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
          onBlur={onPhoneBlur}
          aria-required="true" aria-invalid={errors.phone ? true : undefined} aria-describedby={describedBy('phone', true)}
          className="field-control tabular-nums"
        />
        {!errors.phone && <p id={id('phone-hint')} className="field-hint">{t('checkout.phoneHint')}</p>}
        <FieldError id={id('phone-error')} message={errors.phone} />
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

      <div className="sm:col-span-2">
        <label htmlFor={id('area')} className="field-label">{t('checkout.areaLabel')}</label>
        <AreaCombobox
          id={id('area')}
          value={form.area}
          onSelect={onAreaSelect}
          onClear={onAreaClear}
          onFocus={onFocus}
          invalid={Boolean(errors.area)}
          describedBy={describedBy('area', true)}
        />
        {!errors.area && <p id={id('area-hint')} className="field-hint">{t('checkout.areaHint')}</p>}
        <FieldError id={id('area-error')} message={errors.area} />
      </div>

      {/* District, shown rather than asked for.
          It is already decided by the thana above — every thana belongs to
          exactly one district — so asking again would be a field the customer
          can only get wrong. Showing it read-only confirms we understood where
          they are, which is what they want to check before paying. */}
      <div className="sm:col-span-2">
        <label htmlFor={id('district')} className="field-label">{t('checkout.districtLabel')}</label>
        <output
          id={id('district')}
          className="field-control flex items-center bg-secondary/60 text-muted-foreground"
          aria-live="polite"
          aria-describedby={id('district-hint')}
        >
          {form.district || t('checkout.districtEmpty')}
        </output>
        <p id={id('district-hint')} className="field-hint">{t('checkout.districtAuto')}</p>
      </div>

      <div className="sm:col-span-2">
        <DeliveryZoneCards
          idPrefix={idPrefix}
          areaId={form.area}
          value={form.zone}
          onChange={onZoneChange}
          charges={deliveryCharges}
          invalid={Boolean(errors.zone)}
          describedBy={errors.zone ? id('zone-error') : undefined}
        />
        <FieldError id={id('zone-error')} message={errors.zone} />
      </div>
    </div>
  );
}

interface PaymentMethodPickerProps {
  name: string;
  /** Every supported brand with its current availability (paymentOptions). */
  options: PaymentOption[];
  value: PaymentMethodId;
  onChange: (m: PaymentMethodId) => void;
  codBlocked: boolean;
  /** bKash is settled through its live payment gateway rather than Send Money. */
  bkashGateway?: boolean;
  /** 'grid' = two columns from sm (wide forms); 'list' = one column (narrow panels such as Quick Checkout). */
  layout?: 'grid' | 'list';
}

/**
 * One card per payment brand: official logo, readable name, a native radio
 * (keyboard and screen-reader friendly) and distinct selected, focused and
 * unavailable states. The whole card is the label, so all of it is clickable.
 * Unavailable methods stay visible but cannot be chosen — a logo never implies
 * a method works, and manual wallets say plainly that they are Send Money.
 */
/**
 * Methods the customer can actually use, first.
 *
 * Every brand stays on screen — a shop that hides a wallet it normally takes
 * looks like it stopped taking it. But the original order was the configured
 * one, so with only cash on delivery and Rocket switched on, the list read
 * COD, bKash (off), Nagad (off), Rocket, upay (off): a working option buried
 * between three dead ones, and the customer scrolling past "not available"
 * three times to find it. Stable within each group, so the shop's own order
 * is preserved.
 */
function orderAvailableFirst(options: PaymentOption[], codBlocked: boolean): PaymentOption[] {
  const usable = (o: PaymentOption) => o.available && !(o.id === 'cod' && codBlocked);
  return [...options.filter(usable), ...options.filter((o) => !usable(o))];
}

export function PaymentMethodPicker({ name, options, value, onChange, codBlocked, bkashGateway = false, layout = 'grid' }: PaymentMethodPickerProps) {
  const { t } = useI18n();
  const describe = (o: PaymentOption, disabled: boolean): string => {
    if (disabled) return t('checkout.methodUnavailable');
    if (o.id === 'cod') return t('checkout.codDesc');
    if (o.id === 'bkash' && (o.mode === 'gateway' || bkashGateway)) return t('checkout.bkashGatewayDesc');
    return t('checkout.walletManualDesc', { label: walletLabel(o.id as WalletMethodId) });
  };

  return (
    <fieldset>
      <legend className="sr-only">{t('checkout.paymentMethod')}</legend>
      <div className={cn('grid gap-2', layout === 'grid' && 'sm:grid-cols-2')}>
        {orderAvailableFirst(options, codBlocked).map((o) => {
          const disabled = !o.available || (o.id === 'cod' && codBlocked);
          const selected = !disabled && value === o.id;
          const descId = `${name}-${o.id}-desc`;
          return (
            <label
              key={o.id}
              className={cn(
                'relative flex min-h-[3.75rem] items-center gap-3 rounded-lg border px-3 py-2.5 transition-colors',
                'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary',
                selected ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-input bg-background',
                disabled ? 'cursor-not-allowed bg-secondary/50' : 'cursor-pointer hover:border-foreground/40',
              )}
            >
              <input
                type="radio" name={name} value={o.id} checked={selected} disabled={disabled}
                onChange={() => onChange(o.id)} aria-describedby={descId}
                className="h-5 w-5 shrink-0 accent-primary"
              />
              <span className="inline-flex h-10 w-[5.25rem] shrink-0 items-center justify-center">
                {o.id === 'cod'
                  ? <Banknote className="h-7 w-7 text-foreground/75" aria-hidden="true" />
                  : <PaymentLogo method={o.id as WalletMethodId} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn('block text-[15px] font-semibold', disabled ? 'text-muted-foreground' : 'text-foreground')}>
                  {o.id === 'cod' ? t('checkout.cod') : walletLabel(o.id as WalletMethodId)}
                </span>
                <span id={descId} className="block text-[13px] leading-snug text-muted-foreground">{describe(o, disabled)}</span>
              </span>
            </label>
          );
        })}
      </div>
      {codBlocked && options.some((o) => o.id === 'cod') && <p className="field-error">{t('checkout.codBlocked')}</p>}
    </fieldset>
  );
}

interface OrderTotalsProps {
  subtotal: number;
  discount?: number;
  delivery: number | null;
  /** '' until a thana is chosen; delivery is "pending" up to that point. */
  zone: DeliveryZone | '';
  deliveryKnown: boolean;
  className?: string;
}

/** Amount payable = subtotal − discount + delivery; labelled "excl. delivery" until delivery is known. */
export function payableAmount({ subtotal, discount = 0, delivery, zone, deliveryKnown }: OrderTotalsProps) {
  const includesDelivery = Boolean(zone) && deliveryKnown && delivery !== null;
  return { includesDelivery, amount: Math.max(0, subtotal - discount + (includesDelivery ? (delivery as number) : 0)) };
}

export function OrderTotals(props: OrderTotalsProps) {
  const { subtotal, discount = 0, delivery, zone, deliveryKnown, className } = props;
  const { t } = useI18n();
  const fmt = useFormat();
  const { includesDelivery, amount } = payableAmount(props);

  const deliveryLabel = zone ? (zone === 'inside_dhaka' ? t('checkout.deliveryDhaka') : t('checkout.deliveryOutside')) : t('checkout.delivery');
  const deliveryValue = !zone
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
        <dd className={cn('text-right font-medium', typeof delivery === 'number' && zone && deliveryKnown ? 'tabular-nums' : 'text-muted-foreground')}>{deliveryValue}</dd>
      </div>
      <div className="flex items-baseline justify-between gap-4 border-t border-border pt-3">
        <dt className="font-semibold text-foreground">{includesDelivery ? t('checkout.total') : t('checkout.totalExclDelivery')}</dt>
        <dd className="text-xl font-bold tabular-nums text-foreground">{fmt.price(amount)}</dd>
      </div>
    </dl>
  );
}

export interface WalletPaymentValues {
  paymentPhone: string;
  paymentTxnId: string;
}

export type WalletFieldErrors = Partial<Record<keyof WalletPaymentValues, string>>;

/**
 * Validates the send-money evidence a customer reports back. Mirrored server-side
 * in orders.php — a wallet order without a plausible TxnID is rejected there too.
 */
export function validateWalletPayment(
  values: WalletPaymentValues,
  t: (k: string) => string,
): WalletFieldErrors {
  const e: WalletFieldErrors = {};
  if (!BD_MOBILE_RE.test(normalizeBdPhone(values.paymentPhone))) e.paymentPhone = t('error.correctNumber');
  const txn = normalizeTxnId(values.paymentTxnId);
  if (!txn) e.paymentTxnId = t('error.txnRequired');
  else if (!TXN_ID_RE.test(txn)) e.paymentTxnId = t('error.txnInvalid');
  return e;
}

interface WalletPaymentPanelProps {
  idPrefix: string;
  method: WalletMethodId;
  settings: PaymentSettings;
  orderTotal: number;
  values: WalletPaymentValues;
  errors: WalletFieldErrors;
  onChange: (patch: Partial<WalletPaymentValues>) => void;
  onCopyNumber: (number: string) => void;
}

/**
 * The send-money step, shared by the cart checkout and the Buy Now sheet:
 * where to send, how much to send, then the sender number and transaction ID
 * the shop reconciles against before confirming the order.
 */
export function WalletPaymentPanel({
  idPrefix, method, settings, orderTotal, values, errors, onChange, onCopyNumber,
}: WalletPaymentPanelProps) {
  const { t } = useI18n();
  const fmt = useFormat();
  const id = (s: string) => `${idPrefix}-${s}`;
  const label = walletLabel(method);
  const number = walletNumber(method, settings);
  const sendAmount = walletSendAmount(method, orderTotal, settings);

  // paymentOptions() marks a wallet without a number unavailable, so this is a safety net only.
  if (!number) {
    return (
      <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-[15px] text-destructive">
        {t('checkout.walletUnavailable', { label })}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border p-4">
        <div className="flex items-center gap-2.5">
          <PaymentLogo method={method} size="sm" />
          <p className="text-sm text-muted-foreground">{t('checkout.sendMoneyNumber', { label })}</p>
        </div>
        <div className="mt-1 flex items-center justify-between gap-3">
          <span className="text-2xl font-bold tracking-wide tabular-nums">{number}</span>
          <Button type="button" variant="outline" size="iconLg" onClick={() => onCopyNumber(number)} aria-label={t('checkout.copyNumber')}>
            <Copy aria-hidden="true" />
          </Button>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3 text-[15px]">
          <div>
            <dt className="text-sm text-muted-foreground">{t('checkout.orderAmount')}</dt>
            <dd className="font-semibold tabular-nums">{fmt.price(orderTotal)}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">{t('checkout.sendAmount')}</dt>
            <dd className="font-bold tabular-nums text-primary">{fmt.price(sendAmount)}</dd>
          </div>
        </dl>
        <p className="mt-3 text-sm text-muted-foreground">{t('checkout.walletSteps', { label })}</p>
      </div>

      <div>
        <label htmlFor={id('payment-phone')} className="field-label">{t('checkout.senderNumber')}</label>
        <input
          id={id('payment-phone')} type="tel" inputMode="tel" autoComplete="tel" placeholder="01XXXXXXXXX"
          value={values.paymentPhone}
          onChange={(e) => onChange({ paymentPhone: e.target.value })}
          aria-required="true"
          aria-invalid={errors.paymentPhone ? true : undefined}
          aria-describedby={errors.paymentPhone ? id('payment-phone-error') : undefined}
          className="field-control tabular-nums"
        />
        <FieldError id={id('payment-phone-error')} message={errors.paymentPhone} />
      </div>

      <div>
        <label htmlFor={id('payment-txn')} className="field-label">{t('checkout.txnId')}</label>
        <input
          id={id('payment-txn')} autoComplete="off" autoCapitalize="characters" spellCheck={false}
          value={values.paymentTxnId}
          onChange={(e) => onChange({ paymentTxnId: e.target.value })}
          aria-required="true"
          aria-invalid={errors.paymentTxnId ? true : undefined}
          aria-describedby={errors.paymentTxnId ? id('payment-txn-error') : id('payment-txn-hint')}
          className="field-control font-mono uppercase"
        />
        {!errors.paymentTxnId && <p id={id('payment-txn-hint')} className="field-hint">{t('checkout.txnHint')}</p>}
        <FieldError id={id('payment-txn-error')} message={errors.paymentTxnId} />
      </div>
      <p className="text-[13px] leading-snug text-muted-foreground">{t('checkout.walletPending')}</p>
    </div>
  );
}
