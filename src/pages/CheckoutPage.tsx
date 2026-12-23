import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { getErrorMessage } from '@/lib/errors';
import { useLocation, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { toast } from 'sonner';
import { AlertTriangle, ChevronDown, Loader2, Tag } from 'lucide-react';
import { createOrder as createOrderApi, ApiError } from '@/services/api';
import { createIdempotencyKeeper, orderSignature } from '@/lib/idempotency';
import { useCart, getAvailableStock, computeCouponDiscount, couponEligibleSubtotal } from '@/contexts/CartContext';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import { useProducts } from '@/hooks/useProducts';
import { useDeliveryCharges, usePaymentGateways, useContactInfo, type PaymentMethodId } from '@/hooks/useSettings';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { Button } from '@/components/ui/button';
import StatusNotice from '@/components/common/StatusNotice';
import OptimizedImage from '@/components/ui/optimized-image';
import { ContactFields, DeliveryFields, ShippingRates, BillingFields, PaymentMethodPicker, WalletPaymentPanel, SectionTitle, FIELD_ORDER, contactError, validateDelivery, validateWalletPayment, friendlyOrderError, type FieldErrors, type FormFieldsProps, type WalletPaymentValues, type WalletFieldErrors } from '@/components/checkout/CheckoutFields';
import { OrderLines, OrderTotals, payableAmount, variantText } from '@/components/checkout/OrderSummary';
import CouponField from '@/components/checkout/CouponField';
import { isWalletMethod, normalizeTxnId, paymentOptions } from '@/lib/paymentMethods';
import { evaluatePhoneField, toAsciiDigits } from '@/lib/phone';
import { useSiteSettings } from '@/lib/siteSettings';
import { trackOrderPlaced, trackPurchase, trackInitiateCheckout, trackAddPaymentInfo, trackAddShippingInfo, toGA4Item } from '@/lib/pixelEvents';
import { trackFormStarted, trackFormCompleted, trackCheckoutError } from '@/lib/funnelTracking';
import { sanitizeHTML, sanitizePhone, isHoneypotFilled } from '@/lib/security';
import { checkPhone, shouldBlockCOD, recordOrder, type FraudRecord } from '@/lib/fraudChecker';
import { createBkashPayment, storePendingOrder } from '@/services/bkashService';
import { storePayPulsePending } from '@/services/paypulseService';
import { getBkashPaymentType } from '@/services/paymentConfig';
import type { AreaNames } from '@/lib/areas';
import type { CityPlace } from '@/lib/cityMatch';
import type { DeliveryZone } from '@/lib/districts';
import { deliveryAddress, loadAreaNames, orderPlace, placeOf, zoneOf } from '@/lib/deliveryPlace';
import { zoneRate } from '@/lib/deliveryCharge';
import { loadBuyNowItems, clearBuyNowItem } from '@/lib/buyNowItem';
import { getClickIds } from '@/lib/clickIds';
import { identifyTikTok, identifyMeta } from '@/lib/serverTracking';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { cn } from '@/lib/utils';
import { loadCheckoutDraft, saveCheckoutDraft, clearCheckoutDraft, rememberDetails, contactEmail, fullName, normalizeBdPhone, type CheckoutDraft } from '@/lib/checkoutDraft';
import { useCheckoutLeadCapture } from '@/hooks/useCheckoutLeadCapture';
import type { CartItem } from '@/types';

interface CheckoutPageProps {
  /** Rendered inside a product page instead of as the /checkout route. */
  embedded?: boolean;
  /** The line being bought when embedded: follows the product page's own quantity/variant pickers. */
  embeddedItem?: { productId: string; quantity: number; size?: string; color?: string };
  /** Embedded only: the customer pressed Buy Now, so begin-checkout tracking may fire. */
  armed?: boolean;
}

/**
 * True for failures where the request may have reached the server anyway: a
 * dropped connection or timeout (no HTTP status) or a 5xx/gateway error. A 4xx
 * is a definite rejection and is shown as such.
 */
function isMaybeReceived(err: unknown): boolean {
  if (err instanceof ApiError) return err.status >= 500;
  return err instanceof TypeError || (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'));
}

export default function CheckoutPage({ embedded = false, embeddedItem, armed = true }: CheckoutPageProps = {}) {
  const { items: cartItems, subtotal: cartSubtotal, couponDiscount: cartCouponDiscount, clearCart, appliedCoupon } = useCart();
  const [searchParams] = useSearchParams();
  // Deferral: on the plain /checkout route the form + summary paint from the
  // cart alone; the product list (stock re-check) and the names of the thanas
  // arm after idle or first interaction so they stay off the LCP/TBT window.
  // Buy Now and the embedded product-page checkout resolve their line from the
  // product list, so they arm immediately.
  const [catalogArmed, setCatalogArmed] = useState(embedded);
  useEffect(() => {
    if (catalogArmed) return;
    if (searchParams.get('mode') === 'buynow') { setCatalogArmed(true); return; }
    let done = false;
    const arm = () => { if (!done) { done = true; setCatalogArmed(true); } };
    const events = ['pointerdown', 'keydown', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, arm, { once: true, passive: true }));
    const idle: number = 'requestIdleCallback' in window
      ? window.requestIdleCallback(arm, { timeout: 2500 })
      : globalThis.setTimeout(arm, 1500) as unknown as number;
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, arm));
      // One or the other: the two number their handles apart, so clearing both would stop someone else's timer.
      if ('cancelIdleCallback' in window) window.cancelIdleCallback(idle);
      else globalThis.clearTimeout(idle);
    };
  }, [catalogArmed, searchParams]);
  const { data: allProducts = [], isPending: catalogPending, isError: catalogError, refetch: refetchCatalog } = useProducts({ enabled: catalogArmed });
  // Buy Now is this same page priced for one line instead of the cart, so the
  // form, validation, fraud checks and payment handling stay in one place.
  const buyNowMode = embedded || searchParams.get('mode') === 'buynow';
  // Where PayPulse sends a customer who backed out of the payment page. Their
  // cart was deliberately left intact, so this is a notice, not an error — the
  // order exists and is simply unpaid.
  const paymentCancelled = searchParams.get('payment') === 'cancelled';
  const { data: deliveryCharges } = useDeliveryCharges();

  // Only the identity is stored; price, name and stock come from the catalogue
  // on every render, so a tab left open cannot check out at a stale price.
  const buyNowLines = useMemo<CartItem[]>(() => {
    if (!buyNowMode) return [];
    const stored = embedded ? (embeddedItem ? [embeddedItem] : []) : loadBuyNowItems();
    return stored.flatMap((stored) => {
      const product = allProducts.find((p) => p.id === stored.productId);
      if (!product) return [];
      const variant = stored.size || stored.color
        ? { ...(stored.size ? { size: stored.size } : {}), ...(stored.color ? { color: stored.color } : {}) }
        : undefined;
      const available = getAvailableStock(product, variant);
      if (available <= 0) return [];
      return [{ product, quantity: Math.min(stored.quantity, available), selectedVariant: variant }];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buyNowMode, allProducts, embedded, embeddedItem?.productId, embeddedItem?.quantity, embeddedItem?.size, embeddedItem?.color]);

  // Memoised: this array is an effect dependency, and a fresh one each render
  // would re-fire the begin_checkout tracking on every keystroke.
  const items = useMemo(
    () => (buyNowMode ? buyNowLines : cartItems),
    [buyNowMode, buyNowLines, cartItems],
  );
  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotal = buyNowMode
    ? items.reduce((sum, i) => sum + i.product.price * i.quantity, 0)
    : cartSubtotal;
  const couponDiscount = buyNowMode ? computeCouponDiscount(appliedCoupon, couponEligibleSubtotal(appliedCoupon, items)) : cartCouponDiscount;
  const { data: gateways } = usePaymentGateways();
  const siteSettings = useSiteSettings();
  const { data: contactInfo } = useContactInfo();
  // Every brand is shown; unavailable ones are marked and cannot be chosen.
  const paymentChoices = paymentOptions(gateways, siteSettings.payment);
  const methods = paymentChoices.filter((o) => o.available).map((o) => o.id);
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { customer } = useCustomerAuth();
  const { t } = useI18n();
  const fmt = useFormat();
  const [form, setForm] = useState<CheckoutDraft>(loadCheckoutDraft);
  /** From lg up the summary stands beside the form; below it is a bar on top and the total above the button. */
  const wide = useMediaQuery('(min-width: 1024px)');
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [linesOpen, setLinesOpen] = useState(false);
  const [couponOpen, setCouponOpen] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const [payment, setPayment] = useState<PaymentMethodId>('cod');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState('');
  const [fraudRecord, setFraudRecord] = useState<FraudRecord | null>(null);
  const [codBlocked, setCodBlocked] = useState(false);
  const [bkashMerchantMode, setBkashMerchantMode] = useState(false);
  const [bkashLoading, setBkashLoading] = useState(false);
  // The order exists and the browser is on its way to the payment page. It
  // never clears: the tab is leaving, and re-enabling the button in the moment
  // before it does would let a second tap create a second order.
  const [redirecting, setRedirecting] = useState(false);
  const [wallet, setWallet] = useState<WalletPaymentValues>({ paymentPhone: '', paymentTxnId: '' });
  const [walletErrors, setWalletErrors] = useState<WalletFieldErrors>({});
  // Quiet while the number is still being typed; judged on blur and on submit.
  const [phoneTouched, setPhoneTouched] = useState(false);
  // A rejection from the PHP gate outranks the local hint and stays put until
  // the customer actually changes the number.
  const [serverPhoneError, setServerPhoneError] = useState('');
  const phoneVerdict = evaluatePhoneField(form.phone, phoneTouched);
  const phone = normalizeBdPhone(form.phone);
  const email = contactEmail(form.contact);
  const trackedCheckout = useRef(false);
  const formRef = useRef(form);
  formRef.current = form;

  // ── Delivery ────────────────────────────────────────────────────────────
  const [areas, setAreas] = useState<AreaNames | null>(null);
  useEffect(() => { if (catalogArmed) void loadAreaNames().then(setAreas); }, [catalogArmed]);
  // A half-written city must not move the delivery charge: while it is being
  // typed only a name we know counts, the rest is judged when the field is left.
  const [cityFocused, setCityFocused] = useState(false);
  const found = useMemo(
    () => placeOf({ city: form.city, address: form.address, postalCode: form.postalCode }, areas, !cityFocused),
    [form.city, form.address, form.postalCode, areas, cityFocused],
  );
  const delivered = useRef<{ place: CityPlace | null; zone: DeliveryZone | '' }>({ place: null, zone: 'inside_dhaka' });
  if (found || !cityFocused) delivered.current = { place: found, zone: zoneOf(form, found) };
  const { place, zone } = delivered.current;

  // Match keys for the checkout events: only a complete, valid phone is ever
  // sent (the relays hash it); name/district go along when present.
  const trackedUser = () => {
    if (!phone) return undefined;
    const name = fullName(form);
    return { phone, ...(email ? { email } : {}), ...(name ? { name } : {}), ...(place?.district ? { district: place.district } : {}) };
  };
  useEffect(() => {
    if (phone) { void identifyTikTok(phone, email || undefined); void identifyMeta(phone, email || undefined); }
  }, [phone, email]);
  const formStarted = useRef(false);
  const submittingRef = useRef(false);
  const placedRef = useRef(false);
  // One idempotency key per "same order" (items, phone, district/area, payment,
  // coupon): a retry after a timeout replays the original order server-side
  // instead of creating a second one.
  const idemRef = useRef(createIdempotencyKeeper());
  // bKash: the order created on a previous attempt, so a failed payment-create
  // retries only the payment step for that same order.
  const bkashOrderRef = useRef<{ signature: string; orderId: string; total: number; delivery: number; discount: number } | null>(null);
  // Set when the submit failed for a reason that may still have created the
  // order (network drop, timeout, 5xx): the customer is told to check first.
  const [maybeReceived, setMaybeReceived] = useState(false);
  const errorSummaryRef = useRef<HTMLDivElement>(null);

  // Automatic draft capture: only name, phone and product/option/quantity leave the browser.
  const leadItems = items.map((i) => ({ productId: i.product.id, variant: variantText(i), quantity: i.quantity }));
  const lead = useCheckoutLeadCapture({ source: buyNowMode ? 'buy_now' : 'cart', name: fullName(form), phone: form.phone, items: leadItems, active: !placedRef.current });

  // Nothing to buy → back where it came from (but not while a success screen
  // is being shown). Buy Now waits for the catalogue before deciding the
  // product is gone, otherwise a slow load would bounce the customer out.
  // Empty checkout renders its own empty state below (no redirect): the old
  // null + navigate made the meaningful paint wait for the whole bundle and
  // a route change — checkout mobile LCP was 6.8s of mostly empty screen.

  useEffect(() => { saveCheckoutDraft(form); }, [form]);

  // Signing in fills in what the account knows; what is already typed stays.
  useEffect(() => {
    if (!customer) return;
    const [first = '', ...rest] = customer.name.trim().split(/\s+/);
    setForm((f) => ({
      ...f,
      contact: f.contact || customer.phone,
      phone: f.phone || customer.phone,
      address: f.address || customer.address || '',
      ...(fullName(f) ? {} : { firstName: rest.length ? first : '', lastName: rest.length ? rest.join(' ') : first }),
    }));
  }, [customer]);

  useEffect(() => {
    getBkashPaymentType().then((type) => setBkashMerchantMode(type === 'merchant')).catch(() => {});
    if (items.length > 0 && armed && !trackedCheckout.current) {
      trackInitiateCheckout(subtotal, itemCount, ecomItems(), undefined, trackedUser());
      // begin_checkout click is tracked on the cart page button — not here (avoids duplicates).
      trackedCheckout.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, subtotal, itemCount, armed]);

  // A number that was typed, copied from the contact field or filled in on sign-in is checked once.
  const checkedPhone = useRef(phone);
  useEffect(() => {
    if (checkedPhone.current === phone) return;
    checkedPhone.current = phone;
    setFraudRecord(phone ? checkPhone(phone) : null);
    setCodBlocked(phone !== '' && shouldBlockCOD(phone));
    if (!phone) return;
    fetch('/api/fraud-check.php', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone }),
    }).then((res) => (res.ok ? res.json() : null)).then((json) => {
      if (json?.codBlocked && checkedPhone.current === phone) setCodBlocked(true);
    }).catch(() => {});
  }, [phone]);

  const methodsKey = methods.join(',');
  useEffect(() => {
    const allowed = methods.filter((m) => !(m === 'cod' && codBlocked));
    if (allowed.length && !allowed.includes(payment)) setPayment(allowed[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [methodsKey, codBlocked, payment]);

  /**
   * What delivery costs THIS order.
   *
   * Deliberately not the cart's getDeliveryCharge(): that one applies the
   * free-delivery threshold to the CART subtotal, and in Buy Now mode the cart
   * is a different set of products that this order will not contain. A big
   * cart sitting untouched in the background could therefore show ৳0 delivery
   * on a small Buy Now order — and orders.php, which prices against the lines
   * actually submitted, would charge for it anyway. Same rule, same numbers,
   * applied to the subtotal that is really being bought.
   */
  const chargeFor = (z: DeliveryZone): number | null => {
    if (!deliveryCharges) return null;
    if (deliveryCharges.freeDeliveryMinAmount && subtotal >= deliveryCharges.freeDeliveryMinAmount) return 0;
    return zoneRate(deliveryCharges, z);
  };
  const delivery = zone ? chargeFor(zone) : null;
  const amounts = { subtotal, discount: couponDiscount, code: appliedCoupon?.code, delivery };
  const orderTotal = payableAmount(amounts);

  const handleFormFocus = useCallback(() => {
    if (!formStarted.current) { trackFormStarted('checkout'); formStarted.current = true; }
  }, []);

  const ecomItems = () => items.map((i) => toGA4Item({ id: i.product.id, name: i.product.name, price: i.product.price, category: i.product.category }, i.quantity));

  /** Once per rate, when the city is written or a rate is picked, not on every letter. */
  const trackedZone = useRef('');
  const noteShipping = (z: DeliveryZone | '') => {
    if (!z || trackedZone.current === z) return;
    trackedZone.current = z;
    trackAddShippingInfo(ecomItems(), subtotal, z, trackedUser());
  };

  /** The number the contact field put into the phone field; one the customer typed there is never overwritten. */
  const copiedPhone = useRef('');
  const handleChange: FormFieldsProps['onChange'] = (field, value) => {
    // Bangla digits typed on a Bangla keyboard become ASCII as they are typed,
    // so the 01XXXXXXXXX validation sees the number the customer meant.
    if (['contact', 'phone', 'postalCode', 'billingPhone', 'billingPostalCode'].includes(field)) value = toAsciiDigits(value);
    const patch: Partial<CheckoutDraft> = { [field]: value };
    if (field === 'city') patch.picked = ''; // another city, another rate
    if (field === 'contact') {
      const number = normalizeBdPhone(value);
      const typed = formRef.current.phone;
      if (number && (!typed.trim() || typed === copiedPhone.current)) patch.phone = copiedPhone.current = number;
    }
    setForm((f) => ({ ...f, ...patch }));
    // The phone field's message follows phoneVerdict below.
    if (field === 'phone') setErrors((e) => ({ ...e, contact: formRef.current.contact.trim() ? e.contact : undefined }));
    else setErrors((e) => ({ ...e, [field]: undefined, ...(field === 'city' ? { shipping: undefined } : {}) }));
    if (field === 'phone') setPhoneTouched(false); // stop judging until they finish or leave the field
    if ('phone' in patch) setServerPhoneError(''); // a changed number deserves a fresh verdict
    setApiError('');
    setMaybeReceived(false);
  };

  const handleToggle: FormFieldsProps['onToggle'] = (field, value) => setForm((f) => ({ ...f, [field]: value }));

  const handleContactBlur = () => {
    const { contact, phone: typed } = formRef.current;
    if (contact.trim()) setErrors((e) => ({ ...e, contact: contactError(contact, typed, t) }));
  };

  const handleCityBlur = () => {
    setCityFocused(false);
    if (form.city.trim()) noteShipping(zoneOf(form, placeOf(form, areas)));
  };

  const handlePick = (picked: DeliveryZone) => {
    setForm((f) => ({ ...f, picked }));
    setErrors((e) => ({ ...e, shipping: undefined }));
    noteShipping(picked);
  };

  const fail = (fieldErrors: FieldErrors) => {
    setErrors(fieldErrors);
    const target = FIELD_ORDER.find((f) => fieldErrors[f]);
    window.requestAnimationFrame(() => {
      const el = target ? document.getElementById(`co-${target}`) : null;
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus({ preventScroll: true });
      } else {
        errorSummaryRef.current?.focus();
      }
    });
  };

  // evaluatePhoneField() already stays quiet on an incomplete entry until it is
  // judged eagerly, so its message can be mirrored straight onto the field.
  useEffect(() => {
    setErrors((cur) => ({ ...cur, phone: serverPhoneError || phoneVerdict.message || undefined }));
  }, [serverPhoneError, phoneVerdict.message, form.phone, phoneTouched]);

  const focusPhone = useCallback(() => {
    window.requestAnimationFrame(() => document.getElementById('co-phone')?.focus());
  }, []);

  const copyNumber = useCallback(async (number: string) => {
    try {
      await navigator.clipboard.writeText(number);
      toast.success(t('checkout.numberCopied'));
    } catch { /* clipboard unavailable — the number stays visible on screen */ }
  }, [t]);

  const handleSubmit = async () => {
    if (submittingRef.current || loading || bkashLoading || redirecting) return;
    submittingRef.current = true;
    try { await placeOrder(); } finally { submittingRef.current = false; }
  };

  const placeOrder = async () => {
    if (isHoneypotFilled(honeypot)) return;

    // On submit an incomplete number IS an error, so judge eagerly from here on.
    // validateDelivery() below applies the same rule, which keeps every other
    // field's error visible instead of short-circuiting on the phone alone.
    setPhoneTouched(true);

    // The city for good: every name is known by now, or the customer picks.
    const names = areas ?? await Promise.race([loadAreaNames(), new Promise<null>((done) => setTimeout(done, 2000, null))]);
    const at = placeOf(form, names);
    const finalZone = zoneOf(form, at);
    if (names !== areas) setAreas(names);
    setCityFocused(false);

    if (serverPhoneError) {
      fail({ phone: serverPhoneError });
      return;
    }
    if (fraudRecord?.isBlacklisted) {
      fail({ phone: t('checkout.blacklisted') });
      trackCheckoutError('fraud_blocked', 'Blacklisted phone', orderTotal);
      return;
    }
    const fieldErrors = validateDelivery(form, finalZone, t);
    if (Object.keys(fieldErrors).length || !finalZone) {
      fail(fieldErrors);
      trackCheckoutError('validation', Object.values(fieldErrors).join(', '), orderTotal);
      return;
    }
    // Enter was pressed while the city was still being written: show the new total first.
    if (finalZone !== zone) {
      setApiError(t('checkout.chargeChanged'));
      window.requestAnimationFrame(() => errorSummaryRef.current?.focus());
      return;
    }
    trackFormCompleted('checkout', orderTotal);
    if (payment === 'cod' && codBlocked) {
      fail({ phone: t('checkout.codBlocked') });
      trackCheckoutError('fraud_blocked', 'COD blocked', orderTotal);
      return;
    }

    // Wallet orders must carry send-money evidence; bKash merchant mode is settled by the gateway instead.
    const payByWallet = isWalletMethod(payment) && !(payment === 'bkash' && bkashMerchantMode);
    if (payByWallet) {
      const walletFieldErrors = validateWalletPayment(wallet, t);
      if (Object.keys(walletFieldErrors).length) {
        setWalletErrors(walletFieldErrors);
        setApiError('');
        trackCheckoutError('validation', Object.values(walletFieldErrors).join(', '), orderTotal);
        window.requestAnimationFrame(() => {
          const first = walletFieldErrors.paymentPhone ? 'payment-phone' : 'payment-txn';
          document.getElementById(`co-${first}`)?.focus();
        });
        return;
      }
      setWalletErrors({});
    }

    noteShipping(finalZone);
    trackAddPaymentInfo(orderTotal, payment, ecomItems(), trackedUser());

    const { area, district } = orderPlace(form, at, finalZone);
    const f = {
      name: sanitizeHTML(fullName(form)),
      phone: sanitizePhone(phone),
      area: sanitizeHTML(area),
      district: sanitizeHTML(district),
      zone: finalZone,
      address: sanitizeHTML(deliveryAddress(form, at, district, names)),
    };
    const otherNumber = normalizeBdPhone(form.contact);
    const extraNote = [
      otherNumber && otherNumber !== phone ? `Contact number: ${otherNumber}` : '',
      form.emailOffers && email ? 'Wants offers by email' : '',
      form.smsOffers ? 'Wants offers by SMS' : '',
      form.billingSame ? '' : `Billing address: ${[
        fullName({ firstName: form.billingFirstName, lastName: form.billingLastName }),
        form.billingAddress, form.billingCity, form.billingPostalCode, form.billingPhone,
      ].map((part) => part.trim()).filter(Boolean).join(', ')}`,
    ].filter(Boolean).join(' | ');
    // Client reference — orders.php generates the real unique order ID.
    const clientRef = 'IM' + Date.now().toString().slice(-8);
    const lineItems = items.map((i) => ({
      productId: i.product.id,
      productName: i.product.name,
      quantity: i.quantity,
      price: i.product.price,
      variant: variantText(i) || undefined,
    }));
    const signature = orderSignature({
      items: lineItems.map((l) => ({ productId: l.productId, quantity: l.quantity, variant: l.variant })),
      phone: f.phone, district: f.district, area: f.area, zone: f.zone, payment, couponCode: appliedCoupon?.code,
    });
    const idempotencyKey = idemRef.current.keyFor(signature);
    const orderData = {
      orderId: clientRef, customerName: f.name, customerPhone: f.phone,
      district: f.district, area: f.area, zone: f.zone, address: f.address,
      items: lineItems, subtotal, delivery: delivery ?? 0, discount: couponDiscount, total: orderTotal, payment,
      couponCode: appliedCoupon?.code, status: 'pending', createdAt: new Date().toISOString(),
      idempotencyKey,
      ...(extraNote ? { note: sanitizeHTML(extraNote) } : {}),
      ...(email ? { customerEmail: email } : {}),
      // Attribution for the server-side Purchase event. Absent keys are simply
      // not sent — an order with no ad click carries nothing.
      ...getClickIds(),
      ...(lead.attemptRef() ? { checkoutAttemptRef: lead.attemptRef() } : {}),
      ...(payByWallet ? {
        paymentPhone: sanitizePhone(normalizeBdPhone(wallet.paymentPhone)),
        paymentTxnId: sanitizeHTML(normalizeTxnId(wallet.paymentTxnId)),
      } : {}),
    };

    if (payment === 'bkash' && bkashMerchantMode) {
      // Order first, then a bKash session for exactly that order's server total.
      setBkashLoading(true);
      setApiError('');
      setMaybeReceived(false);
      let orderStage = true; // false once the order exists and only the payment step can fail
      try {
        let existing = bkashOrderRef.current;
        if (!existing || existing.signature !== signature) {
          const created = await createOrderApi({ ...orderData, paymentMode: 'gateway' });
          if (!created || created.success === false || !created.orderId) {
            setApiError(String((created as Record<string, unknown> | undefined)?.error ?? '') || t('error.orderFailed'));
            setBkashLoading(false);
            return;
          }
          existing = {
            signature,
            orderId: String(created.orderId),
            total: Number(created.total ?? orderTotal),
            delivery: Number(created.delivery ?? delivery ?? 0),
            discount: Number(created.discount ?? couponDiscount),
          };
          bkashOrderRef.current = existing;
          try { lead.finish(); } catch { /* best effort */ } // the order exists now; this draft is complete
          rememberDetails(form);
        }
        orderStage = false;
        const result = await createBkashPayment(existing.orderId);
        if (result.data?.bkashURL) {
          try {
            storePendingOrder({ ...orderData, orderId: existing.orderId, total: existing.total, delivery: existing.delivery, discount: existing.discount, buyNow: buyNowMode });
          } catch { /* sessionStorage blocked: the callback page falls back to the server's order */ }
          window.location.href = result.data.bkashURL;
          return;
        }
        throw new Error('bKash URL missing');
      } catch (err) {
        if (err instanceof ApiError && err.field === 'phone') {
          setServerPhoneError(err.message);
        } else if (orderStage && isMaybeReceived(err)) {
          setApiError(t('error.orderMaybeReceived'));
          setMaybeReceived(true);
        } else {
          setApiError(friendlyOrderError(getErrorMessage(err), t));
        }
        trackCheckoutError('payment', getErrorMessage(err) || 'bKash failed', orderTotal);
        setBkashLoading(false);
      }
      return;
    }

    setLoading(true);
    setApiError('');
    setMaybeReceived(false);
    try {
      const apiResult = await createOrderApi(orderData);

      // 202: the submission is held for a human decision. This is NOT an order,
      // so we stay in checkout and say so honestly.
      if (apiResult && apiResult.success === false) {
        const held = String((apiResult as Record<string, unknown>).code ?? '') === 'needs_review';
        setApiError(String((apiResult as Record<string, unknown>).error ?? '') || t('error.orderFailed'));
        trackCheckoutError('api', held ? 'needs_review' : 'rejected', orderTotal);
        window.requestAnimationFrame(() => errorSummaryRef.current?.focus());
        return;
      }

      const confirmedOrderId = String(apiResult?.orderId || clientRef);
      const confirmedTotal = Number(apiResult?.total ?? orderTotal);
      const confirmedDelivery = Number(apiResult?.delivery ?? delivery ?? 0);
      const confirmedDiscount = Number(apiResult?.discount ?? couponDiscount);
      const summaryItems = items.map((i) => ({
        productId: i.product.id, productName: i.product.name, quantity: i.quantity, price: i.product.price,
        variant: variantText(i) || undefined,
        image: i.product.images[0],
      }));

      // ── Automatic verification: the payment happens on PayPulse's page ──
      // Which branch we are on is the SERVER's decision, read off the response;
      // the browser never chooses. No Purchase is reported here — nothing has
      // been paid yet. The confirmation page fires it once the server confirms.
      const paypulse = (apiResult as Record<string, unknown> | undefined)?.paypulse as
        { sessionId?: string; checkoutUrl?: string } | undefined;
      if (apiResult?.verificationMethod === 'paypulse' && paypulse?.checkoutUrl) {
        placedRef.current = true;
        setRedirecting(true);
        lead.finish(); // the order exists; this draft is complete
        rememberDetails(form);
        // Carried across the redirect in sessionStorage, so the address and
        // phone never travel through the payment page's URL or referrer.
        try {
          storePayPulsePending({
            orderId: confirmedOrderId,
            customerName: f.name, customerPhone: f.phone,
            district: f.district, zone: f.zone, address: f.address,
            items: summaryItems,
            subtotal: confirmedTotal - confirmedDelivery + confirmedDiscount,
            delivery: confirmedDelivery, discount: confirmedDiscount, total: confirmedTotal, payment,
            couponCode: appliedCoupon?.code,
            buyNow: buyNowMode,
            eventId: typeof apiResult?.eventId === 'string' ? apiResult.eventId : undefined,
            itemsValue: typeof apiResult?.itemsValue === 'number' ? apiResult.itemsValue : undefined,
          });
        } catch { /* sessionStorage blocked: the confirmation page falls back to the server's order */ }
        // The cart is NOT emptied here — the same rule bKash already follows.
        // Payment can still be cancelled or fail, and a customer sent back to
        // an empty cart has lost their basket for nothing. The confirmation
        // page clears it once the server confirms the payment.
        window.location.href = paypulse.checkoutUrl;
        return;
      }

      // The order is placed. Nothing below may turn that into an error screen:
      // storage, analytics and cleanup are best effort.
      placedRef.current = true;
      idemRef.current.reset(); // an identical later order is a new order, not a replay
      try {
        recordOrder(f.phone, confirmedTotal);
        const trackedItems = items.map((i) => ({ id: i.product.id, quantity: i.quantity, name: i.product.name, price: i.product.price }));
        // The server decides whether this order is a Purchase (accepted COD) and
        // mints its event id; an unverified online payment is only "placed".
        if (apiResult?.purchaseEligible === true && typeof apiResult.eventId === 'string' && apiResult.eventId) {
          trackPurchase(
            confirmedOrderId, apiResult.eventId, confirmedTotal,
            typeof apiResult.itemsValue === 'number' ? apiResult.itemsValue : Math.max(0, confirmedTotal - confirmedDelivery),
            confirmedDelivery, trackedItems, appliedCoupon?.code,
            { name: f.name, phone: f.phone, district: f.district },
          );
        } else {
          trackOrderPlaced(confirmedOrderId, confirmedTotal, trackedItems);
        }
      } catch (sideEffectErr) {
        console.error('[Checkout] post-order side effect failed:', sideEffectErr);
      }
      try {
        lead.finish(); // before clearCart(), so an empty cart is not read as "discard"
        if (buyNowMode) clearBuyNowItem(); else clearCart();
        rememberDetails(form);
        clearCheckoutDraft();
      } catch (cleanupErr) {
        console.error('[Checkout] cleanup failed:', cleanupErr);
      }
      navigate('/order-confirmed', {
        state: {
          orderId: confirmedOrderId, customerName: f.name, customerPhone: f.phone,
          district: f.district, area: f.area, address: f.address, zone: f.zone,
          items: summaryItems, subtotal: confirmedTotal - confirmedDelivery + confirmedDiscount,
          delivery: confirmedDelivery, discount: confirmedDiscount, total: confirmedTotal, payment,
        },
      });
    } catch (err) {
      // The PHP gate is authoritative. If it rejects a number the browser let
      // through, show the identical inline warning on the phone field and keep
      // the customer in checkout — never a success or order-received screen.
      if (err instanceof ApiError && err.field === 'phone') {
        setServerPhoneError(err.message);
        setPhoneTouched(true);
        setApiError('');
        trackCheckoutError('validation', 'server:' + (err.code || 'phone'), orderTotal);
        focusPhone();
        return;
      }
      if (isMaybeReceived(err)) {
        // The request may have reached the server (network drop, timeout, 5xx).
        // The idempotency key makes a retry safe, but the honest message is to check first.
        setApiError(t('error.orderMaybeReceived'));
        setMaybeReceived(true);
      } else {
        setApiError(friendlyOrderError(getErrorMessage(err), t));
      }
      trackCheckoutError('api', getErrorMessage(err) || 'Order creation failed', orderTotal);
      window.requestAnimationFrame(() => errorSummaryRef.current?.focus());
    } finally {
      setLoading(false);
    }
  };

  const head = !embedded && (
    <Helmet>
      <title>Checkout | I Mega Mart</title>
      <meta name="robots" content="noindex, nofollow" />
    </Helmet>
  );

  if (items.length === 0) {
    // Buy Now: the product is resolved from the catalogue. Say so while it
    // loads, and offer a retry when it fails — never a blank page.
    if (buyNowMode && catalogPending) {
      return (
        <div className={embedded ? 'space-y-3' : 'checkout-width space-y-3 py-8'} aria-busy="true" aria-live="polite">
          <div className="skeleton h-7 w-40" />
          <div className="skeleton h-12 w-full max-w-[500px]" />
          <div className="skeleton h-12 w-full max-w-[500px]" />
          <div className="skeleton h-24 w-full max-w-[500px]" />
        </div>
      );
    }
    if (buyNowMode && catalogError) {
      return (
        <div className={embedded ? '' : 'checkout-width py-8'}>
          <StatusNotice tone="error" title={t('checkout.productLoadFailed')} description={t('status.catalogDesc')}
            action={<Button onClick={() => void refetchCatalog()}>{t('common.retry')}</Button>} />
        </div>
      );
    }
    return (
      <div className={embedded ? '' : 'checkout-width py-12 text-center'}>
        {head}
        <h1 className="sr-only">{t('checkout.title')}</h1>
        <p className="text-lg font-semibold">{t('cart.empty')}</p>
        <p className="mt-1 text-sm text-muted-foreground">{t('cart.emptyDesc')}</p>
        <Button asChild className="mt-5"><Link to="/shop">{t('nav.shop')}</Link></Button>
      </div>
    );
  }

  const busy = loading || bkashLoading || redirecting;
  const gatewayPayment = payment === 'bkash' && bkashMerchantMode;
  // Two distinct waits, said out loud: the order being created, then the
  // payment page being opened. A single "processing…" through both reads as a
  // frozen button on a slow connection and invites a second tap.
  const ctaLabel = redirecting ? t('checkout.openingPayment')
    : bkashLoading ? t('checkout.bkashProcessing')
    : loading ? t('checkout.creatingOrder')
    : gatewayPayment ? t('checkout.bkashPay') : t('checkout.complete');

  const fields: FormFieldsProps = { idPrefix: 'co', form, errors, onChange: handleChange, onToggle: handleToggle, onFocus: handleFormFocus };
  const count = t('cart.items', { count: fmt.number(itemCount) });
  const totals = <OrderTotals {...amounts} pending={zone ? t('checkout.deliveryUnknown') : t('checkout.deliveryPending')} />;
  const summary = <div className="space-y-5"><OrderLines items={items} /><CouponField idPrefix="co" />{totals}</div>;

  const formColumn = (
    <>
      {paymentCancelled && !apiError && (
        <div role="status" className="mb-6 flex gap-2 rounded-xl border border-warning/40 bg-warning/5 p-3 text-[15px]">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
          {t('checkout.paymentCancelled')}
        </div>
      )}
      <form id="checkout-form" noValidate onSubmit={(e) => { e.preventDefault(); void handleSubmit(); }} className="space-y-8">
        <div className="space-y-8" onBlur={lead.onFieldBlur}>
          <ContactFields {...fields} onBlur={handleContactBlur} aside={!customer && (
            <Link to="/login" state={{ from: pathname + search, phone: form.phone || normalizeBdPhone(form.contact) }}
              className="tap-safe text-sm text-brand-ink underline-offset-4 hover:underline">{t('nav.signIn')}</Link>
          )} />
          <DeliveryFields {...fields} onPhoneBlur={() => setPhoneTouched(true)} onCityFocus={() => setCityFocused(true)} onCityBlur={handleCityBlur} />
        </div>

        <ShippingRates idPrefix="co" zone={zone} place={place} cityWritten={form.city.trim() !== ''} chargeFor={chargeFor} error={errors.shipping} onPick={handlePick} />

        <section aria-labelledby="co-payment-title">
          <SectionTitle id="co-payment-title">{t('checkout.paymentTitle')}</SectionTitle>
          <p className="mb-3 text-sm text-muted-foreground">{t('checkout.paymentSecure')}</p>
          <PaymentMethodPicker
            name="co-payment" options={paymentChoices} value={payment} codBlocked={codBlocked}
            bkashGateway={bkashMerchantMode}
            onChange={(m) => { setPayment(m); setWalletErrors({}); }}
          >
            {isWalletMethod(payment) && !gatewayPayment && (
              <WalletPaymentPanel
                idPrefix="co"
                method={payment}
                settings={siteSettings.payment}
                orderTotal={orderTotal}
                values={wallet}
                errors={walletErrors}
                onChange={(patch) => {
                  setWallet((cur) => ({ ...cur, ...patch }));
                  setWalletErrors((cur) => ({ ...cur, ...Object.fromEntries(Object.keys(patch).map((k) => [k, ''])) }));
                }}
                onCopyNumber={copyNumber}
              />
            )}
          </PaymentMethodPicker>
        </section>

        <BillingFields {...fields} />

        <div className="space-y-3">
          {!wide && (
            <>
              {couponOpen || appliedCoupon ? <CouponField idPrefix="co-end" autoFocus={!appliedCoupon} /> : (
                <button type="button" onClick={() => setCouponOpen(true)} className="inline-flex h-9 items-center gap-2 rounded-xl border border-[#D5D9E0] bg-white px-3 text-sm font-semibold">
                  <Tag className="h-4 w-4" aria-hidden="true" />{t('checkout.addDiscount')}
                </button>
              )}
              <button type="button" aria-expanded={linesOpen} onClick={() => setLinesOpen((open) => !open)} className="flex w-full items-center gap-3 text-left">
                <OptimizedImage src={items[0].product.images[0]} alt="" widths={[128]} sizes="44px" fit="cover" placeholder={false}
                  className="aspect-square h-11 w-11 shrink-0 overflow-hidden rounded-[10px] border border-border bg-photo" />
                <span className="min-w-0 flex-1">
                  <span className="block text-lg font-semibold leading-6">{delivery === null ? t('checkout.totalExclDelivery') : t('checkout.totalLabel')}</span>
                  <span className="block text-sm leading-5 text-muted-foreground">{count}</span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-lg font-semibold tabular-nums">
                  <span className="text-xs font-normal text-muted-foreground">BDT</span>{fmt.price(orderTotal)}
                  <ChevronDown className={cn('h-4 w-4 transition-transform', linesOpen && 'rotate-180')} aria-hidden="true" />
                </span>
              </button>
              {linesOpen && <div className="space-y-5 rounded-xl bg-[#F5F5F6] p-4 pt-5"><OrderLines items={items} />{totals}</div>}
            </>
          )}
          <div ref={errorSummaryRef} tabIndex={-1} className={cn('scroll-mt-24 outline-none', !apiError && '!mt-0')} aria-live="assertive">
            {apiError && (
              <div role="alert" className="flex gap-2 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-[15px] text-destructive">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <span>
                  {apiError}
                  {maybeReceived && (
                    <> <Link to="/track-order" className="font-semibold underline underline-offset-4">{t('error.checkTrackOrder')}</Link></>
                  )}
                </span>
              </div>
            )}
          </div>
          {/* data-sticky-bar: inside a product page the floating chat button steps aside for it. */}
          <Button type="submit" size="lg" data-sticky-bar className="h-[52px] w-full rounded-xl bg-[#121826] text-[17px] shadow-none hover:bg-primary" disabled={busy} aria-busy={busy || undefined}>
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}{ctaLabel}
          </Button>
          <p className="text-[13px] leading-snug text-muted-foreground">
            {t('checkout.agree')} <Link to="/terms" className="underline underline-offset-2">{t('footer.terms')}</Link> {t('checkout.agreeAnd')} <Link to="/return-policy" className="underline underline-offset-2">{t('footer.returnPolicy')}</Link>.
          </p>
          <input type="text" name="website_url" value={honeypot} onChange={(e) => setHoneypot(e.target.value)}
            className="absolute -left-[9999px] h-0 w-0 opacity-0" tabIndex={-1} autoComplete="off" aria-hidden="true" />
        </div>
      </form>
    </>
  );

  // Inside a product page: no edges of its own, and the product is on screen already.
  if (embedded) {
    return (
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
        <div className="min-w-0">{formColumn}</div>
        {wide && <aside aria-label={t('checkout.summary')}><div className="sticky top-24 rounded-xl bg-[#F5F5F6] p-6">{summary}</div></aside>}
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col bg-white lg:grid lg:grid-cols-[calc(50%+50px)_minmax(0,1fr)]">
      {head}
      {!wide && (
        <aside aria-label={t('checkout.summary')} className="border-b border-border bg-[#F5F5F6]">
          <button type="button" aria-expanded={summaryOpen} onClick={() => setSummaryOpen((open) => !open)} className="checkout-width flex h-[60px] items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-[15px] text-brand-ink">
              {t('checkout.summary')}<ChevronDown className={cn('h-4 w-4 transition-transform', summaryOpen && 'rotate-180')} aria-hidden="true" />
            </span>
            <span className="text-lg font-semibold tabular-nums">{fmt.price(orderTotal)}</span>
          </button>
          {summaryOpen && <div className="checkout-width pb-5 pt-3">{summary}</div>}
        </aside>
      )}
      <div className="checkout-width py-6 lg:mx-0 lg:ml-auto lg:max-w-[540px] lg:py-10 lg:pr-10">
        <h1 className="sr-only">{t('checkout.title')}</h1>
        {formColumn}
        <nav aria-label={t('checkout.policies')} className="mt-10 flex flex-wrap gap-x-5 gap-y-1 text-sm text-brand-ink">
          <Link to="/privacy-policy" className="tap-safe underline-offset-4 hover:underline">{t('footer.privacyPolicy')}</Link>
          <Link to="/shipping-policy" className="tap-safe underline-offset-4 hover:underline">{t('footer.shippingPolicy')}</Link>
          {contactInfo?.phone && <a href={`tel:${contactInfo.phone.replace(/[^\d+]/g, '')}`} className="tap-safe underline-offset-4 hover:underline">{contactInfo.phone}</a>}
        </nav>
      </div>
      {wide && (
        <aside aria-label={t('checkout.summary')} className="border-l border-border bg-[#F5F5F6]">
          <div className="sticky top-0 max-w-[440px] py-10 pl-10">{summary}</div>
        </aside>
      )}
    </div>
  );
}
