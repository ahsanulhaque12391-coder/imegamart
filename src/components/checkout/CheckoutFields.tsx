import type { ReactNode } from 'react';
import { AlertCircle, ChevronDown, CircleHelp, Copy } from 'lucide-react';
import type { CityPlace } from '@/lib/cityMatch';
import { contactEmail, fullName, type CheckoutDraft } from '@/lib/checkoutDraft';
import { ratesFor } from '@/lib/deliveryPlace';
import type { DeliveryZone } from '@/lib/districts';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { cn } from '@/lib/utils';
import { normalizeBdPhone, BD_MOBILE_RE, evaluatePhoneField, PHONE_FORMAT_MESSAGE } from '@/lib/phone';
import { Button } from '@/components/ui/button';
import {
  TXN_ID_RE, normalizeTxnId, walletLabel, walletNumber, walletSendAmount,
  type PaymentMethodId, type PaymentOption, type WalletMethodId,
} from '@/lib/paymentMethods';
import type { PaymentSettings } from '@/lib/siteSettings';
import { PaymentLogo } from '@/components/payment/PaymentLogo';

/** `shipping` is the row of rates, which is no field of its own in the draft. */
export type FieldErrors = Partial<Record<keyof CheckoutDraft | 'shipping', string>>;
/** From top to bottom, so that the first mistake on the page is the one shown. */
export const FIELD_ORDER: (keyof FieldErrors)[] = ['contact', 'lastName', 'address', 'city', 'phone', 'shipping', 'billingAddress'];

/** The longest city a customer can write. orders.php stores 100 characters. */
const CITY_MAX = 80;

/** The contact field is an email address or a mobile number; empty is fine once the phone field has one. */
export function contactError(contact: string, phone: string, t: (k: string) => string): string | undefined {
  if (contact.trim() === '') return normalizeBdPhone(phone) ? undefined : t('error.contactRequired');
  return contactEmail(contact) || normalizeBdPhone(contact) ? undefined : t('error.contactInvalid');
}

/** What an order needs: a name, an address, a city with a delivery rate and a mobile number. The rest is optional. */
export function validateDelivery(form: CheckoutDraft, zone: DeliveryZone | '', t: (k: string) => string): FieldErrors {
  const phone = evaluatePhoneField(form.phone, true);
  const address = form.address.trim();
  const errors: FieldErrors = {
    contact: contactError(form.contact, form.phone, t),
    // One name is enough, in either box.
    lastName: fullName(form) ? undefined : t('error.nameRequired'),
    address: !address || address.length > 500 ? t('error.addressRequired') : undefined,
    city: form.city.trim() ? undefined : t('error.cityRequired'),
    // Same wording the PHP gate returns, so a server rejection reads identically.
    phone: phone.verdict === 'ok' ? undefined : phone.message || PHONE_FORMAT_MESSAGE,
    shipping: form.city.trim() && !zone ? t('error.shippingRequired') : undefined,
    billingAddress: !form.billingSame && !form.billingAddress.trim() ? t('error.billingAddressRequired') : undefined,
  };
  return Object.fromEntries(Object.entries(errors).filter(([, message]) => message));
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

function TextField({ id, label, value, onChange, onFocus, onBlur, error, hint, type = 'text', autoComplete, inputMode, maxLength, required, className, inputClassName }: {
  id: string; label: string; value: string;
  onChange: (v: string) => void; onFocus?: () => void; onBlur?: () => void;
  error?: string;
  /** What the field is for, behind a question mark. */
  hint?: string;
  type?: string; autoComplete?: string; inputMode?: 'tel' | 'email' | 'numeric';
  maxLength?: number; required?: boolean; className?: string; inputClassName?: string;
}) {
  return (
    <div className={className}>
      <div className="mfield">
        <input
          id={id} name={id} type={type} autoComplete={autoComplete} inputMode={inputMode}
          enterKeyHint="next" maxLength={maxLength} placeholder=" "
          value={value} onChange={(e) => onChange(e.target.value)} onFocus={onFocus} onBlur={onBlur}
          aria-required={required || undefined} aria-invalid={error ? true : undefined}
          aria-describedby={[error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined}
          className={cn('mfield-control', hint && 'pr-11', inputClassName)}
        />
        <label htmlFor={id} className="mfield-label">{label}</label>
        {hint && (
          <span className="group absolute inset-y-0 right-0 grid w-11 place-items-center">
            {/* The input names the hint already, so this is one stop less for the keyboard. */}
            <button type="button" tabIndex={-1} aria-hidden="true" className="grid h-full w-full place-items-center text-muted-foreground">
              <CircleHelp className="h-[18px] w-[18px]" />
            </button>
            <span id={`${id}-hint`} role="tooltip"
              className="invisible absolute bottom-[calc(100%-6px)] right-1 z-10 w-52 rounded-lg bg-[#121826] px-3 py-2 text-center text-[13px] leading-snug text-white opacity-0 transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
              {hint}
            </span>
          </span>
        )}
      </div>
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

/** The shop delivers in Bangladesh only: it is shown, as on Shopify, and has nothing to choose. */
function CountryField({ id }: { id: string }) {
  const { t } = useI18n();
  return (
    <div className="mfield mfield--filled col-span-2">
      <select id={id} name={id} autoComplete="country" value="BD" onChange={() => {}} className="mfield-control appearance-none pr-10">
        <option value="BD">{t('checkout.bangladesh')}</option>
      </select>
      <label htmlFor={id} className="mfield-label">{t('checkout.countryLabel')}</label>
      <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
    </div>
  );
}

function CheckRow({ id, label, checked, onChange }: {
  id: string; label: string; checked: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="flex min-h-8 w-fit cursor-pointer items-center gap-2.5 text-[15px] leading-5 text-foreground">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mcheck" />
      <span>{label}</span>
    </label>
  );
}

/** Large for Contact, Delivery and Payment; small for the questions that follow from them. */
export function SectionTitle({ id, small, children }: { id: string; small?: boolean; children: ReactNode }) {
  return <h2 id={id} className={cn('font-semibold tracking-tight text-foreground', small ? 'mb-3 !text-[17px] md:!text-[17px]' : '!text-xl md:!text-xl')}>{children}</h2>;
}

type TextKey = { [K in keyof CheckoutDraft]: CheckoutDraft[K] extends string ? K : never }[keyof CheckoutDraft];
type ToggleKey = { [K in keyof CheckoutDraft]: CheckoutDraft[K] extends boolean ? K : never }[keyof CheckoutDraft];

export interface FormFieldsProps {
  idPrefix: string;
  form: CheckoutDraft;
  errors: FieldErrors;
  onChange: (field: Exclude<TextKey, 'picked'>, value: string) => void;
  onToggle: (field: ToggleKey, value: boolean) => void;
  onFocus?: () => void;
}

export function ContactFields({ idPrefix, form, errors, onChange, onToggle, onFocus, onBlur, aside }: FormFieldsProps & {
  onBlur: () => void;
  /** Stands at the end of the title: the sign-in link. */
  aside?: ReactNode;
}) {
  const { t } = useI18n();
  const id = (f: string) => `${idPrefix}-${f}`;
  return (
    <section aria-labelledby={id('contact-title')}>
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <SectionTitle id={id('contact-title')}>{t('checkout.contactTitle')}</SectionTitle>
        {aside}
      </div>
      <TextField id={id('contact')} label={t('checkout.contactLabel')} value={form.contact} hint={t('checkout.contactHint')}
        onChange={(v) => onChange('contact', v)} onFocus={onFocus} onBlur={onBlur} error={errors.contact}
        autoComplete="email" inputMode="email" maxLength={120} required className="mb-1.5" />
      <CheckRow id={id('emailOffers')} label={t('checkout.emailOffers')}
        checked={form.emailOffers} onChange={(v) => onToggle('emailOffers', v)} />
    </section>
  );
}

export function DeliveryFields({ idPrefix, form, errors, onChange, onToggle, onFocus, onPhoneBlur, onCityFocus, onCityBlur }: FormFieldsProps & {
  /** Fired when the phone field loses focus, so a complete entry can be judged. */
  onPhoneBlur: () => void;
  /** While the city is being typed, half a name must not move the delivery charge. */
  onCityFocus: () => void;
  onCityBlur: () => void;
}) {
  const { t } = useI18n();
  const id = (f: string) => `${idPrefix}-${f}`;
  return (
    <section aria-labelledby={id('delivery-title')}>
      <div className="mb-3"><SectionTitle id={id('delivery-title')}>{t('checkout.deliveryTitle')}</SectionTitle></div>
      <div className="mb-1.5 grid grid-cols-2 gap-2.5">
        <CountryField id={id('country')} />
        <TextField id={id('firstName')} label={t('checkout.firstName')} value={form.firstName}
          onChange={(v) => onChange('firstName', v)} onFocus={onFocus} autoComplete="given-name" maxLength={60} />
        <TextField id={id('lastName')} label={t('checkout.lastName')} value={form.lastName}
          onChange={(v) => onChange('lastName', v)} onFocus={onFocus} error={errors.lastName}
          autoComplete="family-name" maxLength={60} required />
        <TextField id={id('address')} label={t('checkout.address')} value={form.address}
          onChange={(v) => onChange('address', v)} onFocus={onFocus} error={errors.address}
          autoComplete="street-address" maxLength={500} required className="col-span-2" />
        <TextField id={id('city')} label={t('checkout.city')} value={form.city}
          onChange={(v) => onChange('city', v)} onFocus={() => { onFocus?.(); onCityFocus(); }} onBlur={onCityBlur} error={errors.city}
          autoComplete="address-level2" maxLength={CITY_MAX} required />
        <TextField id={id('postalCode')} label={t('checkout.postalCode')} value={form.postalCode}
          onChange={(v) => onChange('postalCode', v)} onFocus={onFocus}
          autoComplete="postal-code" inputMode="numeric" maxLength={10} />
        <TextField id={id('phone')} label={t('checkout.phone')} value={form.phone} hint={t('checkout.phoneHint')}
          onChange={(v) => onChange('phone', v)} onFocus={onFocus} onBlur={onPhoneBlur} error={errors.phone}
          type="tel" autoComplete="tel" inputMode="tel" maxLength={20} required className="col-span-2" />
      </div>
      <CheckRow id={id('saveInfo')} label={t('checkout.saveInfo')} checked={form.saveInfo} onChange={(v) => onToggle('saveInfo', v)} />
      <CheckRow id={id('smsOffers')} label={t('checkout.smsOffers')} checked={form.smsOffers} onChange={(v) => onToggle('smsOffers', v)} />
    </section>
  );
}

/**
 * Two rates, as on Alloy, but the city chooses: a town around Dhaka turns the first one
 * into the sub-area's, and a rate that is too cheap for the city cannot be taken. The
 * customer chooses when we do not know the city.
 */
export function ShippingRates({ idPrefix, zone, place, cityWritten, chargeFor, error, onPick }: {
  idPrefix: string;
  zone: DeliveryZone | '';
  place: CityPlace | null;
  cityWritten: boolean;
  /** What delivery to a zone costs this order, free delivery applied; null until the rates have loaded. */
  chargeFor: (zone: DeliveryZone) => number | null;
  error?: string;
  onPick: (zone: DeliveryZone) => void;
}) {
  const { t } = useI18n();
  const fmt = useFormat();
  const id = (f: string) => `${idPrefix}-${f}`;
  const label = (z: DeliveryZone) => (z === 'inside_dhaka' ? t('checkout.rateInside') : t(`zone.${z}`));
  const price = (z: DeliveryZone) => {
    const charge = chargeFor(z);
    return charge === null ? '' : charge === 0 ? t('checkout.free') : fmt.price(charge);
  };
  return (
    <section aria-labelledby={id('shipping-title')}>
      <SectionTitle id={id('shipping-title')} small>{t('checkout.shippingMethod')}</SectionTitle>
      <div className="mgroup" role="radiogroup" aria-labelledby={id('shipping-title')} aria-describedby={error ? id('shipping-error') : undefined}>
        {ratesFor(place).map(({ zone: z, available }, i) => (
          <label key={i} className={cn('mgroup-row font-medium', z === zone && 'mgroup-row-on', !available && 'cursor-not-allowed text-muted-foreground')}>
            <input id={i === 0 ? id('shipping') : undefined} type="radio" name={id('shipping')} value={z} checked={z === zone} disabled={!available}
              onChange={() => onPick(z)} className="mradio" />
            <span className="min-w-0 flex-1">{label(z)}</span>
            <span className="shrink-0 tabular-nums">{price(z)}</span>
          </label>
        ))}
      </div>
      {/* The charge changes further up the form than the eye is: say it to a screen reader. */}
      <p role="status" className="sr-only">{zone && cityWritten ? `${label(zone)} ${price(zone)}` : ''}</p>
      {!zone && !error && <p className="mt-2 text-sm text-muted-foreground">{t('checkout.pickRate')}</p>}
      <FieldError id={id('shipping-error')} message={error} />
    </section>
  );
}

/** Billing address: same as shipping, or a different address. */
export function BillingFields({ idPrefix, form, errors, onChange, onToggle, onFocus }: FormFieldsProps) {
  const { t } = useI18n();
  const id = (f: string) => `${idPrefix}-${f}`;
  const same = form.billingSame;
  const row = (value: boolean, label: string) => (
    <label className={cn('mgroup-row font-medium', same === value && 'mgroup-row-on')}>
      <input type="radio" name={id('billing')} checked={same === value} onChange={() => onToggle('billingSame', value)} className="mradio" />
      {label}
    </label>
  );
  return (
    <section aria-labelledby={id('billing-title')}>
      <SectionTitle id={id('billing-title')} small>{t('checkout.billingTitle')}</SectionTitle>
      <div className="mgroup" role="radiogroup" aria-labelledby={id('billing-title')}>
        <div>{row(true, t('checkout.billingSame'))}</div>
        <div>
          {row(false, t('checkout.billingDifferent'))}
          {!same && (
            <div className="grid grid-cols-2 gap-2.5 rounded-b-[11px] bg-[#F5F5F6] p-3.5">
              <CountryField id={id('billingCountry')} />
              <TextField id={id('billingFirstName')} label={t('checkout.firstName')} value={form.billingFirstName}
                onChange={(v) => onChange('billingFirstName', v)} onFocus={onFocus} autoComplete="billing given-name" maxLength={60} />
              <TextField id={id('billingLastName')} label={t('checkout.lastName')} value={form.billingLastName}
                onChange={(v) => onChange('billingLastName', v)} onFocus={onFocus} autoComplete="billing family-name" maxLength={60} />
              <TextField id={id('billingAddress')} label={t('checkout.address')} value={form.billingAddress}
                onChange={(v) => onChange('billingAddress', v)} onFocus={onFocus} error={errors.billingAddress}
                autoComplete="billing street-address" maxLength={300} required className="col-span-2" />
              <TextField id={id('billingCity')} label={t('checkout.city')} value={form.billingCity}
                onChange={(v) => onChange('billingCity', v)} onFocus={onFocus} autoComplete="billing address-level2" maxLength={CITY_MAX} />
              <TextField id={id('billingPostalCode')} label={t('checkout.postalCode')} value={form.billingPostalCode}
                onChange={(v) => onChange('billingPostalCode', v)} onFocus={onFocus} autoComplete="billing postal-code" inputMode="numeric" maxLength={10} />
              <TextField id={id('billingPhone')} label={t('checkout.phoneOptional')} value={form.billingPhone}
                onChange={(v) => onChange('billingPhone', v)} onFocus={onFocus} type="tel" autoComplete="billing tel" inputMode="tel" maxLength={20} className="col-span-2" />
            </div>
          )}
        </div>
      </div>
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
  /** What the chosen wallet needs: number, amount, transaction ID. Opens under its row. */
  children?: ReactNode;
}

/**
 * Methods the customer can actually use, first.
 *
 * Every brand stays on screen — a shop that hides a wallet it normally takes
 * looks like it stopped taking it. But a working option must not be buried
 * between dead ones. Stable within each group, so the shop's own order is kept.
 */
function orderAvailableFirst(options: PaymentOption[], codBlocked: boolean): PaymentOption[] {
  const usable = (o: PaymentOption) => o.available && !(o.id === 'cod' && codBlocked);
  return [...options.filter(usable), ...options.filter((o) => !usable(o))];
}

/**
 * One row per payment method: a native radio (keyboard and screen-reader friendly),
 * the name and the official logo; the whole row is the label. The chosen one opens
 * and says how it is paid. Unavailable methods stay visible but cannot be chosen — a
 * logo never implies a method works.
 */
export function PaymentMethodPicker({ name, options, value, onChange, codBlocked, bkashGateway = false, children }: PaymentMethodPickerProps) {
  const { t } = useI18n();
  const describe = (o: PaymentOption): string => {
    if (o.id === 'cod') return t('checkout.codPanel');
    if (o.id === 'bkash' && (o.mode === 'gateway' || bkashGateway)) return t('checkout.bkashGatewayDesc');
    return t('checkout.walletManualDesc', { label: walletLabel(o.id as WalletMethodId) });
  };

  return (
    <fieldset>
      <legend className="sr-only">{t('checkout.paymentMethod')}</legend>
      <div className="mgroup">
        {orderAvailableFirst(options, codBlocked).map((o) => {
          const disabled = !o.available || (o.id === 'cod' && codBlocked);
          const selected = !disabled && value === o.id;
          const descId = `${name}-${o.id}-desc`;
          return (
            <div key={o.id}>
              <label className={cn('mgroup-row', selected && 'mgroup-row-on', disabled && 'cursor-not-allowed')}>
                <input
                  type="radio" name={name} value={o.id} checked={selected} disabled={disabled}
                  onChange={() => onChange(o.id)} aria-describedby={selected || disabled ? descId : undefined}
                  className="mradio"
                />
                <span className="min-w-0 flex-1">
                  <span className={cn('block font-medium', disabled && 'text-muted-foreground')}>
                    {o.id === 'cod' ? t('checkout.codTitle') : walletLabel(o.id as WalletMethodId)}
                  </span>
                  {disabled && <span id={descId} className="block text-[13px] leading-snug text-muted-foreground">{t('checkout.methodUnavailable')}</span>}
                </span>
                {o.id !== 'cod' && <PaymentLogo method={o.id as WalletMethodId} size="sm" />}
              </label>
              {selected && (
                <div className="space-y-4 rounded-b-[11px] bg-[#F5F5F6] p-3.5 text-[15px] leading-relaxed">
                  <p id={descId}>{describe(o)}</p>
                  {children}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {codBlocked && options.some((o) => o.id === 'cod') && <p className="field-error">{t('checkout.codBlocked')}</p>}
    </fieldset>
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
 * The send-money step: where to send, how much to send, then the sender number
 * and transaction ID the shop reconciles against before confirming the order.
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
    <div className="space-y-2.5">
      <div className="rounded-xl border border-[#D5D9E0] bg-white p-3.5">
        <p className="text-sm text-muted-foreground">{t('checkout.sendMoneyNumber', { label })}</p>
        <div className="mt-0.5 flex items-center justify-between gap-3">
          <span className="text-xl font-bold tracking-wide tabular-nums">{number}</span>
          <Button type="button" variant="outline" size="iconLg" onClick={() => onCopyNumber(number)} aria-label={t('checkout.copyNumber')}>
            <Copy aria-hidden="true" />
          </Button>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3">
          <div>
            <dt className="text-sm text-muted-foreground">{t('checkout.orderAmount')}</dt>
            <dd className="font-semibold tabular-nums">{fmt.price(orderTotal)}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">{t('checkout.sendAmount')}</dt>
            <dd className="font-bold tabular-nums text-brand-ink">{fmt.price(sendAmount)}</dd>
          </div>
        </dl>
      </div>
      <TextField id={id('payment-phone')} label={t('checkout.senderNumber')} value={values.paymentPhone}
        onChange={(v) => onChange({ paymentPhone: v })} error={errors.paymentPhone}
        type="tel" autoComplete="tel" inputMode="tel" maxLength={20} required />
      <TextField id={id('payment-txn')} label={t('checkout.txnId')} value={values.paymentTxnId} hint={t('checkout.txnHint')}
        onChange={(v) => onChange({ paymentTxnId: v })} error={errors.paymentTxnId}
        autoComplete="off" maxLength={40} required inputClassName="font-mono uppercase" />
      <p className="text-[13px] leading-snug text-muted-foreground">{t('checkout.walletPending')}</p>
    </div>
  );
}
