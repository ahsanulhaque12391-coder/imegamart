import { AlertCircle, Banknote, ChevronDown, Copy, Truck } from 'lucide-react';
import { DHAKA_PLACES, OTHER_DISTRICTS, deliveryPlace, type DeliveryZone } from '@/lib/districts';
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
export const FIELD_ORDER: (keyof CheckoutDraft)[] = ['phone', 'email', 'firstName', 'lastName', 'address', 'district', 'phone', 'billingAddress'];

/** The longest thana a customer may write for themselves. orders.php stores 120. */
export const AREA_TEXT_MAX = 80;

/**
 * Shopify field structure, our server rules: contact (email or mobile),
 * first + last name, address, city/district (prices delivery), phone.
 * Apartment and postal code are optional, exactly as on Shopify.
 */
export function validateDelivery(form: CheckoutDraft, t: (k: string) => string): FieldErrors {
  const e: FieldErrors = {};
  const first = (form.firstName ?? '').trim();
  const last = (form.lastName ?? '').trim();
  if (!first && !form.name.trim()) e.firstName = t('error.nameRequired');
  if (!last && form.name.trim().split(/\s+/).filter(Boolean).length < 2) e.lastName = t('error.lastNameRequired');
  // Same wording the PHP gate returns, so a server rejection reads identically.
  const phoneVerdict = evaluatePhoneField(form.phone, true);
  if (phoneVerdict.verdict !== 'ok') e.phone = phoneVerdict.message || PHONE_FORMAT_MESSAGE;
  const address = form.address.trim();
  if (!address || address.length > 500) e.address = t('error.addressRequired');
  // The city/district has to be one we list: it is what orders.php stores and
  // the only thing that prices the delivery.
  if (!deliveryPlace(form.area)) e.district = t('error.cityRequired');
  if (form.billingSame === false && !(form.billingAddress ?? '').trim()) {
    e.billingAddress = t('error.billingAddressRequired');
  }
  if (form.email?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) e.email = t('error.emailInvalid');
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
  onToggle: (field: 'marketing' | 'saveInfo' | 'billingSame', value: boolean) => void;
  onFocus?: () => void;
  /** Fired when the phone field loses focus, so a complete entry can be judged. */
  onPhoneBlur?: () => void;
  /** An entry of the City / District list was chosen, which decides the delivery charge. */
  onPlaceChange: (place: string) => void;
  /** What delivery to a zone costs this order, free delivery applied; null until the rates have loaded. */
  chargeFor: (zone: DeliveryZone) => number | null;
}

function TextField({ id, label, value, onChange, onFocus, onBlur, error, type = 'text', autoComplete, inputMode, maxLength, required, className }: {
  id: string; label: string; value: string;
  onChange: (v: string) => void; onFocus?: () => void; onBlur?: () => void;
  error?: string; type?: string; autoComplete?: string; inputMode?: 'tel' | 'email' | 'numeric';
  maxLength?: number; required?: boolean; className?: string;
}) {
  return (
    <div className={className}>
      <div className="mfield">
        <input
          id={id} name={id} type={type} autoComplete={autoComplete} inputMode={inputMode}
          enterKeyHint="next" maxLength={maxLength} placeholder=" "
          value={value} onChange={(e) => onChange(e.target.value)} onFocus={onFocus} onBlur={onBlur}
          aria-required={required || undefined} aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="mfield-control"
        />
        <label htmlFor={id} className="mfield-label">{label}</label>
      </div>
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

function CitySelect({ id, label, value, onChange, onFocus, error, placeholder }: {
  id: string; label: string; value: string;
  onChange: (place: string) => void; onFocus?: () => void; error?: string; placeholder: string;
}) {
  const { t } = useI18n();
  return (
    <div>
      <div className="mfield mfield--filled">
        <select
          id={id} name={id} autoComplete="address-level1"
          value={value} onChange={(e) => onChange(e.target.value)} onFocus={onFocus}
          aria-required="true" aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          // Half-width on phones: every pixel counts for names like "Brahmanbaria".
          className="mfield-control appearance-none text-ellipsis pr-8"
        >
          <option value="">{placeholder}</option>
          <optgroup label={t('checkout.cityGroupDhaka')}>
            {DHAKA_PLACES.map((p) => <option key={p.value} value={p.value}>{p.en}</option>)}
          </optgroup>
          <optgroup label={t('checkout.cityGroupOther')}>
            {OTHER_DISTRICTS.map((p) => <option key={p.value} value={p.value}>{p.en}</option>)}
          </optgroup>
        </select>
        <label htmlFor={id} className="mfield-label">{label}</label>
        <ChevronDown
          className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
      </div>
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

function CheckRow({ id, label, checked, onChange }: {
  id: string; label: string; checked: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center gap-2.5 text-[15px] text-foreground">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5 shrink-0 rounded accent-[#121826]" />
      <span>{label}</span>
    </label>
  );
}

const sectionTitle = 'mb-3 text-lg font-semibold tracking-tight text-[#121826]';

/**
 * The Shopify checkout, field for field, in Bangla: Contact (email or mobile
 * + marketing opt-in) → Delivery (country, first/last name, address,
 * apartment optional, city + postal code optional, phone, save-info) →
 * Shipping method, which the city decides → Billing address same/different.
 * Payment sits between Shipping and Billing in the page, as on Shopify.
 * There is deliberately no landmark/thana field — Alloy does not have one.
 */
export function DeliveryFields({
  idPrefix, form, errors, onChange, onToggle, onFocus, onPhoneBlur,
  onPlaceChange, chargeFor,
}: DeliveryFieldsProps) {
  const { t } = useI18n();
  const fmt = useFormat();
  const id = (f: string) => `${idPrefix}-${f}`;
  const charge = form.zone ? chargeFor(form.zone) : null;

  return (
    <div className="space-y-7">
      {/* ── Contact ─────────────────────────────────────────────────── */}
      <section aria-labelledby={id('contact-title')}>
        <h2 id={id('contact-title')} className={sectionTitle}>{t('checkout.contactTitle')}</h2>
        <div className="grid gap-3">
          <TextField id={id('phone')} label={t('checkout.phoneLabel')} value={form.phone}
            onChange={(v) => onChange('phone', v)} onFocus={onFocus} onBlur={onPhoneBlur} error={errors.phone}
            type="tel" autoComplete="tel" inputMode="tel" maxLength={20} required />
          <TextField id={id('email')} label={t('checkout.emailOptional')} value={form.email ?? ''}
            onChange={(v) => onChange('email', v)} onFocus={onFocus} error={errors.email}
            type="email" autoComplete="email" inputMode="email" maxLength={120} />
          <CheckRow id={id('marketing')} label={t('checkout.marketing')}
            checked={form.marketing === true} onChange={(v) => onToggle('marketing', v)} />
        </div>
      </section>

      {/* ── Delivery ────────────────────────────────────────────────── */}
      <section aria-labelledby={id('delivery-title')}>
        <h2 id={id('delivery-title')} className={sectionTitle}>{t('checkout.deliveryTitle')}</h2>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <div className="mfield mfield--filled">
              <select id={id('country')} name="country" autoComplete="country-name" value="Bangladesh"
                onChange={() => {}} onFocus={onFocus} className="mfield-control appearance-none pr-10">
                <option value="Bangladesh">{t('checkout.bangladesh')}</option>
              </select>
              <label htmlFor={id('country')} className="mfield-label">{t('checkout.countryLabel')}</label>
              <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            </div>
          </div>
          <TextField id={id('firstName')} label={t('checkout.firstName')} value={form.firstName ?? ''}
            onChange={(v) => onChange('firstName', v)} onFocus={onFocus} error={errors.firstName}
            autoComplete="given-name" maxLength={60} required />
          <TextField id={id('lastName')} label={t('checkout.lastName')} value={form.lastName ?? ''}
            onChange={(v) => onChange('lastName', v)} onFocus={onFocus} error={errors.lastName}
            autoComplete="family-name" maxLength={60} required />
          <TextField id={id('address')} label={t('checkout.addressShopify')} value={form.address}
            onChange={(v) => onChange('address', v)} onFocus={onFocus} error={errors.address}
            autoComplete="street-address" maxLength={500} required className="col-span-2" />
          <TextField id={id('apartment')} label={t('checkout.apartment')} value={form.apartment ?? ''}
            onChange={(v) => onChange('apartment', v)} onFocus={onFocus}
            autoComplete="address-line2" maxLength={120} className="col-span-2" />
          <CitySelect id={id('district')} label={t('checkout.cityLabel')} value={form.area}
            onChange={onPlaceChange} onFocus={onFocus} error={errors.district}
            placeholder={t('checkout.districtPlaceholder')} />
          <TextField id={id('postalCode')} label={t('checkout.postalCode')} value={form.postalCode ?? ''}
            onChange={(v) => onChange('postalCode', v)} onFocus={onFocus}
            autoComplete="postal-code" inputMode="numeric" maxLength={10} />
          <div className="col-span-2">
            <CheckRow id={id('saveInfo')} label={t('checkout.saveInfo')}
              checked={form.saveInfo === true} onChange={(v) => onToggle('saveInfo', v)} />
          </div>
        </div>
      </section>

      {/* ── Shipping method ─────────────────────────────────────────────
          Nothing to choose: the city / district above decides the rate, for
          Savar and the other towns around Dhaka as well. */}
      <section aria-labelledby={id('shipping-title')}>
        <h2 id={id('shipping-title')} className={sectionTitle}>{t('checkout.shippingMethod')}</h2>
        <div role="status" className={cn('mgroup-row cursor-default', form.zone && 'mgroup-row-on')}>
          <Truck className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          {form.zone ? (
            <>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{t(`zone.${form.zone}`)}</span>
                <span className="block text-sm text-muted-foreground">{t(`zone.${form.zone}.time`)}</span>
              </span>
              <span className="shrink-0 font-medium tabular-nums">
                {charge === null ? t('checkout.deliveryUnknown') : charge === 0 ? t('checkout.free') : fmt.price(charge)}
              </span>
            </>
          ) : (
            <span className="text-[15px] text-muted-foreground">{t('checkout.shippingHint')}</span>
          )}
        </div>
      </section>
    </div>
  );
}

/** Billing address: same as shipping, or a different address (Shopify-style). */
export function BillingFields({ idPrefix, form, errors, onChange, onToggle, onFocus }: {
  idPrefix: string; form: CheckoutDraft; errors: FieldErrors;
  onChange: (field: keyof CheckoutDraft, value: string) => void;
  onToggle: (field: 'billingSame', value: boolean) => void;
  onFocus?: () => void;
}) {
  const { t } = useI18n();
  const id = (f: string) => `${idPrefix}-${f}`;
  const same = form.billingSame !== false;
  return (
    <section aria-labelledby={id('billing-title')}>
      <h2 id={id('billing-title')} className={sectionTitle}>{t('checkout.billingTitle')}</h2>
      <div className="mgroup" role="radiogroup" aria-label={t('checkout.billingTitle')}>
        <label className={cn('mgroup-row', same && 'mgroup-row-on')}>
          <input type="radio" name={id('billing')} checked={same} onChange={() => onToggle('billingSame', true)}
            className="h-5 w-5 shrink-0 accent-foreground" />
          <span className="flex-1 text-[15px] font-medium">{t('checkout.billingSame')}</span>
        </label>
        <label className={cn('mgroup-row', !same && 'mgroup-row-on')}>
          <input type="radio" name={id('billing')} checked={!same} onChange={() => onToggle('billingSame', false)}
            className="h-5 w-5 shrink-0 accent-foreground" />
          <span className="flex-1 text-[15px] font-medium">{t('checkout.billingDifferent')}</span>
        </label>
      </div>
      {!same && (
        <div className="mt-3 grid grid-cols-2 gap-3 rounded-b-xl border border-t-0 border-border bg-[#F6F7F9] p-4">
          <div className="col-span-2">
            <div className="mfield mfield--filled">
              <select id={id('billingCountry')} name="billing-country" value="Bangladesh" onChange={() => {}}
                className="mfield-control appearance-none pr-10">
                <option value="Bangladesh">{t('checkout.bangladesh')}</option>
              </select>
              <label htmlFor={id('billingCountry')} className="mfield-label">{t('checkout.countryLabel')}</label>
              <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            </div>
          </div>
          <TextField id={id('billingAddress')} label={t('checkout.addressShopify')} value={form.billingAddress ?? ''}
            onChange={(v) => onChange('billingAddress', v)} onFocus={onFocus} error={errors.billingAddress}
            autoComplete="billing street-address" maxLength={500} required className="col-span-2" />
          <TextField id={id('billingApartment')} label={t('checkout.apartment')} value={form.billingApartment ?? ''}
            onChange={(v) => onChange('billingApartment', v)} onFocus={onFocus}
            maxLength={120} className="col-span-2" />
          <CitySelect id={id('billingCity')} label={t('checkout.cityLabel')} value={form.billingCity ?? ''}
            onChange={(v) => onChange('billingCity', v)} onFocus={onFocus}
            placeholder={t('checkout.districtPlaceholder')} />
          <TextField id={id('billingPostalCode')} label={t('checkout.postalCode')} value={form.billingPostalCode ?? ''}
            onChange={(v) => onChange('billingPostalCode', v)} onFocus={onFocus}
            inputMode="numeric" maxLength={10} />
          <TextField id={id('billingPhone')} label={t('checkout.phoneLabel')} value={form.billingPhone ?? ''}
            onChange={(v) => onChange('billingPhone', v)} onFocus={onFocus}
            type="tel" inputMode="tel" maxLength={20} className="col-span-2" />
        </div>
      )}
    </section>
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
  /** '' until a delivery area is chosen; delivery is "pending" up to that point. */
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

  const deliveryLabel = t('checkout.shippingLabel');
  const deliveryValue = !zone
    ? t('checkout.deliveryPending')
    : !deliveryKnown || delivery === null
      ? t('checkout.deliveryUnknown')
      : delivery === 0 ? t('checkout.free') : fmt.price(delivery);

  return (
    <dl className={cn('space-y-2 text-[15px]', className)}>
      <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{t('checkout.subtotalLabel')}</dt><dd className="font-medium tabular-nums">{fmt.price(subtotal)}</dd></div>
      {discount > 0 && (
        <div className="flex justify-between gap-4 text-success"><dt>{t('checkout.discount')}</dt><dd className="font-medium tabular-nums">−{fmt.price(discount)}</dd></div>
      )}
      <div className="flex justify-between gap-4">
        <dt className="text-muted-foreground">{deliveryLabel}</dt>
        <dd className={cn('text-right font-medium', typeof delivery === 'number' && zone && deliveryKnown ? 'tabular-nums' : 'text-muted-foreground')}>{deliveryValue}</dd>
      </div>
      <div className="flex items-baseline justify-between gap-4 border-t border-border pt-3">
        <dt className="font-semibold text-foreground">{includesDelivery ? t('checkout.totalLabel') : t('checkout.totalExclDelivery')}</dt>
        <dd className="text-xl font-bold tabular-nums text-foreground"><span className="mr-1 text-xs font-medium text-muted-foreground">BDT</span>{fmt.price(amount)}</dd>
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
