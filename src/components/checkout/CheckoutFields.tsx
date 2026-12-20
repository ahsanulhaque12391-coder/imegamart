import { AlertCircle, Banknote, ChevronDown, Copy } from 'lucide-react';
import { DISTRICTS, findArea, isKnownDistrict, type Area, type DeliveryZone } from '@/lib/areas';
import AreaCombobox from '@/components/checkout/AreaCombobox';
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
export const FIELD_ORDER: (keyof CheckoutDraft)[] = ['name', 'phone', 'address', 'district', 'area', 'zone'];

/** The longest thana a customer may write for themselves. orders.php stores 120. */
export const AREA_TEXT_MAX = 80;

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
  // The district has to be one we list. It is what orders.php stores and, for
  // a thana written by hand, it is the only thing that can price the delivery.
  if (!form.district || !isKnownDistrict(form.district)) e.district = t('error.districtRequired');
  // The thana may be a row we recognise OR a place the customer wrote. What it
  // may not be is blank, or a single stray character.
  const area = form.area.trim();
  const known = findArea(area);
  if (!area) e.area = t('error.areaRequired');
  else if (known && form.district && known.districtBn !== form.district) e.area = t('error.areaRequired');
  else if (!known && (area.length < 2 || area.length > AREA_TEXT_MAX)) e.area = t('error.areaRequired');
  // zone auto-derived from district/area; server (orders.php) is authoritative.
  if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) e.email = t('checkout.emailOptional');
  return e;
}

/**
 * Customer-facing server messages are full sentences ("… Please try again.");
 * technical ones ("Failed to fetch", "Missing required field: x") are not, and get a friendly message.
 */
export function friendlyOrderError(message: string | undefined, t: (k: string) => string): string {
  if (message && /failed to fetch|networkerror|load failed|network request failed|unexpected token|invalid json|non-json|empty response|timed out|aborted/i.test(message)) {
    return t('error.network');
  }
  return message && /[.!।]$/.test(message.trim()) ? message : t('error.orderFailed');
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
  /** A district was chosen, which re-scopes the thana list below it. */
  onDistrictChange: (districtBn: string) => void;
  /** A thana was chosen from the list: sets area, district and the zone. */
  onAreaSelect: (area: Area) => void;
  /** A thana we do not list, written by the customer. '' clears the field. */
  onAreaFreeText: (text: string) => void;
  /** The customer overrode the auto-detected zone. */
  onZoneChange: (zone: DeliveryZone) => void;
  /** Live rates, so each zone card shows what it actually costs. */
  deliveryCharges?: { insideDhaka: number; outsideDhaka: number } | null;
  /** Zones the server would not charge for this address. */
  disabledZones?: DeliveryZone[];
}

export function DeliveryFields({
  idPrefix, form, errors, onChange, onFocus, onPhoneBlur,
  onDistrictChange, onAreaSelect, onAreaFreeText, onZoneChange, deliveryCharges, disabledZones,
}: DeliveryFieldsProps) {
  const { t } = useI18n();
  const id = (f: string) => `${idPrefix}-${f}`;
  const errorId = (f: keyof CheckoutDraft) => (errors[f] ? id(`${f}-error`) : undefined);

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <div className="mfield">
          <input
            id={id('name')} name="name" autoComplete="name" enterKeyHint="next" maxLength={100}
            placeholder=" "
            value={form.name} onChange={(e) => onChange('name', e.target.value)} onFocus={onFocus}
            aria-required="true" aria-invalid={errors.name ? true : undefined} aria-describedby={errorId('name')}
            className="mfield-control"
          />
          <label htmlFor={id('name')} className="mfield-label">{t('checkout.nameLabel')}</label>
        </div>
        <FieldError id={id('name-error')} message={errors.name} />
      </div>

      <div className="sm:col-span-2">
        <div className="mfield">
          <input
            id={id('phone')} name="tel" type="tel" inputMode="tel" autoComplete="tel" enterKeyHint="next" maxLength={20}
            placeholder=" "
            value={form.phone} onChange={(e) => onChange('phone', e.target.value)} onFocus={onFocus}
            onBlur={onPhoneBlur}
            aria-required="true" aria-invalid={errors.phone ? true : undefined} aria-describedby={errorId('phone')}
            className="mfield-control tabular-nums"
          />
          <label htmlFor={id('phone')} className="mfield-label">{t('checkout.phoneLabel')}</label>
        </div>
        <FieldError id={id('phone-error')} message={errors.phone} />
      </div>

      <div className="sm:col-span-2">
        <div className="mfield mfield--tall">
          <textarea
            id={id('address')} name="street-address" autoComplete="street-address" rows={3} maxLength={500}
            placeholder=" "
            value={form.address} onChange={(e) => onChange('address', e.target.value)} onFocus={onFocus}
            aria-required="true" aria-invalid={errors.address ? true : undefined} aria-describedby={errorId('address')}
            className="mfield-control resize-y"
          />
          <label htmlFor={id('address')} className="mfield-label">{t('checkout.addressLabel')}</label>
        </div>
        <FieldError id={id('address-error')} message={errors.address} />
      </div>

      <div>
        <div className="mfield">
          <input id={id('email')} name="email" type="email" autoComplete="email" maxLength={120} placeholder=" "
            value={form.email ?? ''} onChange={(e) => onChange('email', e.target.value)} onFocus={onFocus} className="mfield-control" />
          <label htmlFor={id('email')} className="mfield-label">{t('checkout.emailOptional')}</label>
        </div>
        <FieldError id={id('email-error')} message={errors.email} />
      </div>
      <div>
        <div className="mfield">
          <input id={id('landmark')} name="landmark" maxLength={120} placeholder=" "
            value={form.landmark ?? ''} onChange={(e) => onChange('landmark', e.target.value)} onFocus={onFocus} className="mfield-control" />
          <label htmlFor={id('landmark')} className="mfield-label">{t('checkout.landmark')}</label>
        </div>
      </div>

      {/* District first, because it is what narrows the thana list under it —
          and, for a thana the customer writes themselves, it is the only thing
          left that can price the delivery. */}
      <div>
        <div className="mfield mfield--filled">
          <select
            id={id('district')} name="district" autoComplete="address-level1"
            value={form.district} onChange={(e) => onDistrictChange(e.target.value)} onFocus={onFocus}
            aria-required="true" aria-invalid={errors.district ? true : undefined} aria-describedby={errorId('district')}
            className="mfield-control appearance-none pr-10"
          >
            <option value="">{t('checkout.districtPlaceholder')}</option>
            {DISTRICTS.map((d) => (
              <option key={d.bn} value={d.bn}>{d.en}</option>
            ))}
          </select>
          <label htmlFor={id('district')} className="mfield-label">{t('checkout.districtLabel')}</label>
          {/* appearance-none took the native arrow with it; drawn here so it
              follows the theme the way a background image could not. */}
          <ChevronDown
            className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
        </div>
        <FieldError id={id('district-error')} message={errors.district} />
      </div>

      <div>
        <AreaCombobox
          id={id('area')}
          label={t('checkout.areaLabel')}
          district={form.district}
          value={form.area}
          onSelect={onAreaSelect}
          onFreeText={onAreaFreeText}
          onFocus={onFocus}
          invalid={Boolean(errors.area)}
          describedBy={errorId('area')}
        />
        <FieldError id={id('area-error')} message={errors.area} />
      </div>

      {form.zone && (
        <div className="sm:col-span-2">
          <p className="rounded-lg bg-secondary px-4 py-3 text-sm text-muted-foreground" role="status">
            {t('checkout.zoneAuto')} · {form.zone === 'inside_dhaka' ? t('checkout.deliveryEstimateDhaka') : t('checkout.deliveryEstimateOutside')}
          </p>
        </div>
      )}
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

export function PaymentMethodPicker({ name, options, value, onChange, codBlocked, bkashGateway = false }: PaymentMethodPickerProps) {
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
      {/* One block with hairlines, not a grid of cards: the methods are a
          single question, and on a phone the two-column grid put a usable
          method beside an unavailable one at the same visual weight. */}
      <div className="mgroup">
        {orderAvailableFirst(options, codBlocked).map((o) => {
          const disabled = !o.available || (o.id === 'cod' && codBlocked);
          const selected = !disabled && value === o.id;
          const descId = `${name}-${o.id}-desc`;
          return (
            <label
              key={o.id}
              className={cn(
                'mgroup-row',
                'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-primary',
                selected && 'mgroup-row-on',
                disabled ? 'cursor-not-allowed bg-secondary/40' : 'hover:bg-accent/20',
              )}
            >
              <input
                type="radio" name={name} value={o.id} checked={selected} disabled={disabled}
                onChange={() => onChange(o.id)} aria-describedby={descId}
                className="h-5 w-5 shrink-0 accent-foreground"
              />
              {/* Wide enough for the md logo slot (76×32) with room to spare:
                  a narrower box squeezes the lockups out of proportion, which
                  is the one thing the provider marks may not do. */}
              <span className="inline-flex h-10 w-[5.25rem] shrink-0 items-center justify-center">
                {o.id === 'cod'
                  ? <Banknote className="h-6 w-6 text-foreground/75" aria-hidden="true" />
                  : <PaymentLogo method={o.id as WalletMethodId} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn('block text-[15px] font-medium', disabled ? 'text-muted-foreground' : 'text-foreground')}>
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
            <dd className="font-bold tabular-nums text-brand-ink">{fmt.price(sendAmount)}</dd>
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
