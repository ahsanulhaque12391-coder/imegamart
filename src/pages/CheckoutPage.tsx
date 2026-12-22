import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { getErrorMessage } from '@/lib/errors';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { toast } from 'sonner';
import { ChevronRight, AlertTriangle, Loader2, Minus, Plus, Trash2, ShieldCheck } from 'lucide-react';
import { createOrder as createOrderApi, ApiError } from '@/services/api';
import { createIdempotencyKeeper, orderSignature } from '@/lib/idempotency';
import { useCart, getAvailableStock, computeCouponDiscount, couponEligibleSubtotal } from '@/contexts/CartContext';
import { useProducts } from '@/hooks/useProducts';
import { useDeliveryCharges, usePaymentGateways, useContactInfo, type PaymentMethodId } from '@/hooks/useSettings';
import { Button } from '@/components/ui/button';
import StatusNotice from '@/components/common/StatusNotice';
import OptimizedImage from '@/components/ui/optimized-image';
import CheckoutUpsell from '@/components/conversion/CheckoutUpsell';
import { DeliveryFields, BillingFields, PaymentMethodPicker, OrderTotals, WalletPaymentPanel, FIELD_ORDER, validateDelivery, validateWalletPayment, friendlyOrderError, payableAmount, type FieldErrors, type WalletPaymentValues, type WalletFieldErrors } from '@/components/checkout/CheckoutFields';
import { isWalletMethod, normalizeTxnId, paymentOptions } from '@/lib/paymentMethods';
import { evaluatePhoneField } from '@/lib/phone';
import { useSiteSettings } from '@/lib/siteSettings';
import { trackOrderPlaced, trackPurchase, trackInitiateCheckout, trackAddPaymentInfo, trackAddShippingInfo, toGA4Item } from '@/lib/pixelEvents';
import { trackFormStarted, trackFormCompleted, trackCheckoutError } from '@/lib/funnelTracking';
import { sanitizeHTML, sanitizePhone, isHoneypotFilled } from '@/lib/security';
import { checkPhone, shouldBlockCOD, recordOrder, type FraudRecord } from '@/lib/fraudChecker';
import { createBkashPayment, storePendingOrder } from '@/services/bkashService';
import { storePayPulsePending } from '@/services/paypulseService';
import { getBkashPaymentType } from '@/services/paymentConfig';
import { chargedZone, zoneForDistrict, type DeliveryZone } from '@/lib/areas';
import { loadBuyNowItems, addBuyNowItem, clearBuyNowItem, setBuyNowItems } from '@/lib/buyNowItem';
import { getClickIds } from '@/lib/clickIds';
import { identifyTikTok, identifyMeta } from '@/lib/serverTracking';
import CouponField from '@/components/checkout/CouponField';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { loadCheckoutDraft, saveCheckoutDraft, clearCheckoutDraft, normalizeBdPhone, BD_MOBILE_RE, type CheckoutDraft } from '@/lib/checkoutDraft';
import { useCheckoutLeadCapture } from '@/hooks/useCheckoutLeadCapture';
import type { CartItem, Product } from '@/types';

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
  const {
    items: cartItems, subtotal: cartSubtotal, couponDiscount: cartCouponDiscount,
    clearCart, appliedCoupon, addToCart, updateQuantity, removeFromCart,
  } = useCart();
  const [searchParams] = useSearchParams();
  // Catalogue deferral: on the plain /checkout route the form + summary paint
  // from the cart alone; the product list (upsell + stock re-check) arms after
  // idle or first interaction so it stays off the LCP/TBT window. Buy Now and
  // the embedded product-page checkout resolve their line from it, so they
  // arm immediately.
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
      if ('cancelIdleCallback' in window) window.cancelIdleCallback(idle as number);
      window.clearTimeout(idle);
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

  // Bumped whenever the Buy Now lines change in sessionStorage, which React
  // cannot see on its own.
  const [buyNowRevision, setBuyNowRevision] = useState(0);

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
  }, [buyNowMode, allProducts, buyNowRevision, embedded, embeddedItem?.productId, embeddedItem?.quantity, embeddedItem?.size, embeddedItem?.color]);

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
  // The catalogue has to arrive before a missing product means "gone".
  const catalogueReady = allProducts.length > 0;
  const { data: gateways } = usePaymentGateways();
  const siteSettings = useSiteSettings();
  const { data: contactInfo } = useContactInfo();
  // Every brand is shown; unavailable ones are marked and cannot be chosen.
  const paymentChoices = paymentOptions(gateways, siteSettings.payment);
  const methods = paymentChoices.filter((o) => o.available).map((o) => o.id);
  const navigate = useNavigate();
  const { t } = useI18n();
  const fmt = useFormat();
  const [form, setForm] = useState<CheckoutDraft>(loadCheckoutDraft);
  const [honeypot, setHoneypot] = useState('');
  const [note, setNote] = useState('');
  const [termsAgreed, setTermsAgreed] = useState(true);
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
  const phoneBlocksSubmit = serverPhoneError !== ''
    || phoneVerdict.verdict === 'invalid' || phoneVerdict.verdict === 'blocked';
  const trackedCheckout = useRef(false);
  // Match keys for the checkout events: only a complete, valid phone is ever
  // sent (the relays hash it); name/district go along when present.
  const formRef = useRef(form);
  formRef.current = form;
  const trackedUser = () => {
    const f = formRef.current;
    const phone = normalizeBdPhone(f.phone);
    if (!BD_MOBILE_RE.test(phone)) return undefined;
    return { phone, ...(f.email?.trim() ? { email: f.email.trim() } : {}), ...(f.name.trim() ? { name: f.name.trim() } : {}), ...(f.district ? { district: f.district } : {}) };
  };
  useEffect(() => {
    const phone = normalizeBdPhone(form.phone);
    if (BD_MOBILE_RE.test(phone)) { void identifyTikTok(phone, form.email?.trim() || undefined); void identifyMeta(phone, form.email?.trim() || undefined); }
  }, [form.phone, form.email]);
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
  const leadItems = items.map((i) => ({
    productId: i.product.id,
    variant: i.selectedVariant ? [i.selectedVariant.size, i.selectedVariant.color].filter(Boolean).join(' / ') : '',
    quantity: i.quantity,
  }));
  const lead = useCheckoutLeadCapture({ source: buyNowMode ? 'buy_now' : 'cart', name: form.name, phone: form.phone, items: leadItems, active: !placedRef.current });

  // Nothing to buy → back where it came from (but not while a success screen
  // is being shown). Buy Now waits for the catalogue before deciding the
  // product is gone, otherwise a slow load would bounce the customer out.
  // Empty checkout renders its own empty state below (no redirect): the old
  // null + navigate made the meaningful paint wait for the whole bundle and
  // a route change — checkout mobile LCP was 6.8s of mostly empty screen.

  useEffect(() => { saveCheckoutDraft(form); }, [form]);

  useEffect(() => {
    getBkashPaymentType().then((type) => setBkashMerchantMode(type === 'merchant')).catch(() => {});
    if (items.length > 0 && armed && !trackedCheckout.current) {
      const ecomItems = items.map((i) => toGA4Item({ id: i.product.id, name: i.product.name, price: i.product.price, category: i.product.category }, i.quantity));
      trackInitiateCheckout(subtotal, itemCount, ecomItems, undefined, trackedUser());
      // begin_checkout click is tracked on the cart page button — not here (avoids duplicates).
      trackedCheckout.current = true;
    }
  }, [items, subtotal, itemCount, armed]);

  const methodsKey = methods.join(',');
  useEffect(() => {
    const allowed = methods.filter((m) => !(m === 'cod' && codBlocked));
    if (allowed.length && !allowed.includes(payment)) setPayment(allowed[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [methodsKey, codBlocked, payment]);

  const deliveryKnown = Boolean(deliveryCharges);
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
  const chargeFor = useCallback((zone: DeliveryZone | ''): number | null => {
    if (!deliveryCharges || !zone) return null;
    if (deliveryCharges.freeDeliveryMinAmount && subtotal >= deliveryCharges.freeDeliveryMinAmount) return 0;
    return zone === 'inside_dhaka' ? deliveryCharges.insideDhaka : deliveryCharges.outsideDhaka;
  }, [deliveryCharges, subtotal]);

  // The zone orders.php will charge, so the quote is the charge (a cheaper pick than the thana is not offered).
  const zone = chargedZone(form.area, form.district, form.zone) || (form.district ? zoneForDistrict(form.district) : '');
  const insideBlocked = chargedZone(form.area, form.district, 'inside_dhaka') === 'outside_dhaka';
  const delivery = chargeFor(zone);
  // What each card actually costs this order, so a qualifying order shows ৳0 on
  // both cards rather than advertising a charge the total then contradicts.
  const insideDhakaPrice = chargeFor('inside_dhaka');
  const outsideDhakaPrice = chargeFor('outside_dhaka');
  const zonePrices = insideDhakaPrice !== null && outsideDhakaPrice !== null
    ? { insideDhaka: insideDhakaPrice, outsideDhaka: outsideDhakaPrice }
    : null;
  const { amount: payable, includesDelivery } = payableAmount({ subtotal, discount: couponDiscount, delivery, zone, deliveryKnown });
  const orderTotal = Math.max(0, subtotal - couponDiscount + (delivery ?? 0));

  const cartIds = new Set(items.map((i) => i.product.id));
  const cartCategories = new Set(items.map((i) => i.product.categorySlug));
  const upsellProducts = allProducts.filter((p) => cartCategories.has(p.categorySlug) && !cartIds.has(p.id) && p.stock > 0 && !p.variants?.some((v) => v.size || v.color)).slice(0, 3);

  const handleFormFocus = useCallback(() => {
    if (!formStarted.current) { trackFormStarted('checkout'); formStarted.current = true; }
  }, []);

  const ecomItems = () => items.map((i) => toGA4Item({ id: i.product.id, name: i.product.name, price: i.product.price, category: i.product.category }, i.quantity));

  const handleChange = (field: keyof CheckoutDraft, value: string) => {
    // Bangla digits typed on a Bangla keyboard become ASCII as they are typed,
    // so the 01XXXXXXXXX validation sees the number the customer meant.
    if (field === 'phone' || field === 'billingPhone') value = value.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
    setForm((f) => {
      const next: CheckoutDraft = { ...f, [field]: value };
      // Shopify fields, derived server values: first+last = name, and the
      // contact field feeds email or phone depending on what was typed.
      if (field === 'firstName' || field === 'lastName') {
        next.name = `${next.firstName ?? ''} ${next.lastName ?? ''}`.trim();
      }
      return next;
    });
    if (field !== 'phone') setErrors((e) => ({ ...e, [field]: undefined }));
    setApiError('');
    setMaybeReceived(false);
    if (field === 'phone') {
      const raw = value;
      if (field === 'phone') {
        setPhoneTouched(false);     // stop judging until they finish or leave the field
        setServerPhoneError('');    // a changed number deserves a fresh verdict
      }
      const clean = normalizeBdPhone(raw);
      if (BD_MOBILE_RE.test(clean)) {
        setFraudRecord(checkPhone(clean));
        setCodBlocked(shouldBlockCOD(clean));
        fetch('/api/fraud-check.php', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: clean }),
        }).then((res) => (res.ok ? res.json() : null)).then((json) => {
          if (json?.codBlocked && normalizeBdPhone(formRef.current.phone) === clean) setCodBlocked(true);
        }).catch(() => {});
      } else if (field === 'phone') {
        setFraudRecord(null);
        setCodBlocked(false);
      }
    }
  };

  const handleToggle = (field: 'marketing' | 'saveInfo' | 'billingSame', value: boolean) => {
    setForm((f) => ({ ...f, [field]: value }));
  };

  /**
   * Choosing a city/district auto-selects its shipping method (Dhaka = inside,
   * everywhere else = outside), exactly the zone orders.php charges for that
   * district. The cards stay visible so the dearer zone can still be picked.
   */
  const handleDistrictChange = useCallback((districtBn: string) => {
    const zone = districtBn ? zoneForDistrict(districtBn) : '';
    setForm((f) => ({ ...f, district: districtBn, area: districtBn, zone }));
    setErrors((e) => ({ ...e, district: undefined, zone: undefined }));
    setApiError('');
    if (zone) trackAddShippingInfo(ecomItems(), subtotal, zone, trackedUser());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotal, items]);

  const handleZoneChange = useCallback((zone: DeliveryZone) => {
    setForm((f) => ({ ...f, zone }));
    setErrors((e) => ({ ...e, zone: undefined }));
    trackAddShippingInfo(ecomItems(), subtotal, zone, trackedUser());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotal, items]);

  const changeQty = (item: CartItem, next: number) => {
    if (buyNowMode) {
      if (embedded) return;
      const lines = loadBuyNowItems().map((l) =>
        l.productId === item.product.id && (l.size ?? '') === (item.selectedVariant?.size ?? '') && (l.color ?? '') === (item.selectedVariant?.color ?? '')
          ? { ...l, quantity: next } : l).filter((l) => l.quantity > 0);
      setBuyNowItems(lines);
      setBuyNowRevision((n) => n + 1);
      return;
    }
    if (next <= 0) removeFromCart(item.product.id, item.selectedVariant);
    else updateQuantity(item.product.id, next, item.selectedVariant);
  };

  /**
   * Add an upsell to THIS order.
   *
   * In Buy Now mode that is not the cart. It used to be: the button called
   * addToCart(), the cart is not what a Buy Now checkout reads, and so the
   * product was never in the summary, never in the total, and never in the
   * order — while the button showed a tick. It went to the cart to be found
   * later, which is not what "add" meant here.
   *
   * Returns whether the line was actually added, so the button can keep
   * showing a plus when stock refused it.
   */
  const handleUpsellAdd = (product: Product): boolean => {
    if (buyNowMode) {
      if (getAvailableStock(product) <= 0) {
        toast.error(t('toast.stockLimit'));
        return false;
      }
      addBuyNowItem({ productId: product.id, quantity: 1 });
      setBuyNowRevision((n) => n + 1);
      toast.success(t('toast.added'));
      return true;
    }
    if (addToCart(product)) {
      toast.success(t('toast.added'));
      return true;
    }
    toast.error(t('toast.stockLimit'));
    return false;
  };

  const fail = (fieldErrors: FieldErrors) => {
    setErrors(fieldErrors);
    // A bad phone number takes focus even when other fields are also empty:
    // it is the one the server will refuse outright.
    const target = fieldErrors.phone ? 'phone' : FIELD_ORDER.find((f) => fieldErrors[f]);
    // The zone is a radio group, so there is no element with the field's own
    // id — focus its first option instead of silently focusing nothing.
    const targetId = target === 'zone' ? 'co-zone-inside_dhaka' : target ? `co-${target}` : '';
    window.requestAnimationFrame(() => {
      const el = targetId ? document.getElementById(targetId) : null;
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
    if (isHoneypotFilled(honeypot) || submittingRef.current || loading || bkashLoading || redirecting) return;

    // On submit an incomplete number IS an error, so judge eagerly from here on.
    // validateDelivery() below applies the same rule, which keeps every other
    // field's error visible instead of short-circuiting on the phone alone.
    setPhoneTouched(true);

    if (fraudRecord?.isBlacklisted) {
      fail({ phone: t('checkout.blacklisted') });
      trackCheckoutError('fraud_blocked', 'Blacklisted phone', orderTotal);
      return;
    }
    const fieldErrors = validateDelivery({ ...form, zone }, t);
    if (Object.keys(fieldErrors).length) {
      fail(fieldErrors);
      trackCheckoutError('validation', Object.values(fieldErrors).join(', '), orderTotal);
      return;
    }
    if (!termsAgreed) {
      setApiError(t('checkout.termsRequired'));
      window.requestAnimationFrame(() => document.getElementById('co-terms')?.focus());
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

    trackAddPaymentInfo(orderTotal, payment, ecomItems(), trackedUser());

    const fullAddress = [form.address.trim(), form.apartment?.trim(), form.postalCode?.trim() ? `Postal: ${form.postalCode.trim()}` : '']
      .filter(Boolean).join(', ');
    const f: CheckoutDraft = {
      name: sanitizeHTML(`${form.firstName ?? ''} ${form.lastName ?? ''}`.trim() || form.name.trim()),
      phone: sanitizePhone(normalizeBdPhone(form.phone)),
      area: form.area || form.district,
      district: sanitizeHTML(form.district),
      zone,
      address: sanitizeHTML(fullAddress),
    };
    const extraNote = [
      note.trim(),
      form.marketing ? 'Marketing opt-in: yes' : '',
      form.billingSame === false
        ? `Billing address: ${[form.billingAddress, form.billingApartment, form.billingCity, form.billingPostalCode, form.billingPhone].filter(Boolean).join(', ')}`
        : '',
    ].filter(Boolean).join(' | ');
    // Client reference — orders.php generates the real unique order ID.
    const clientRef = 'IM' + Date.now().toString().slice(-8);
    const lineItems = items.map((i) => ({
      productId: i.product.id,
      productName: i.product.name,
      quantity: i.quantity,
      price: i.product.price,
      variant: i.selectedVariant ? [i.selectedVariant.size, i.selectedVariant.color].filter(Boolean).join(' / ') : undefined,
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
      ...(form.email?.trim() ? { customerEmail: form.email.trim() } : {}),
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

    submittingRef.current = true;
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
        variant: i.selectedVariant ? [i.selectedVariant.size, i.selectedVariant.color].filter(Boolean).join(' / ') : undefined,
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
        // Carried across the redirect in sessionStorage, so the address and
        // phone never travel through the payment page's URL or referrer.
        try {
          storePayPulsePending({
            orderId: confirmedOrderId,
            customerName: f.name, customerPhone: f.phone,
            district: f.district, area: f.area, address: f.address,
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
        if (form.saveInfo) saveCheckoutDraft(form); else clearCheckoutDraft();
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
      submittingRef.current = false;
    }
  };

  if (items.length === 0) {
    // Buy Now: the product is resolved from the catalogue. Say so while it
    // loads, and offer a retry when it fails — never a blank page.
    if (buyNowMode && catalogPending) {
      return (
        <div className={embedded ? 'space-y-3' : 'container py-8'} aria-busy="true" aria-live="polite">
          <div className="skeleton h-7 w-40" />
          <div className="skeleton h-12 w-full" />
          <div className="skeleton h-12 w-full" />
          <div className="skeleton h-24 w-full" />
        </div>
      );
    }
    if (buyNowMode && catalogError) {
      return (
        <div className={embedded ? '' : 'container py-8'}>
          <StatusNotice tone="error" title={t('checkout.productLoadFailed')} description={t('status.catalogDesc')}
            action={<Button onClick={() => void refetchCatalog()}>{t('common.retry')}</Button>} />
        </div>
      );
    }
    return (
      <div className={embedded ? '' : 'container max-w-6xl py-4 md:py-10'}>
        {!embedded && (
          <Helmet>
            <title>Checkout | I Mega Mart</title>
            <meta name="robots" content="noindex, nofollow" />
          </Helmet>
        )}
        <h1 className="mb-5">{t('checkout.title')}</h1>
        <div className="rounded-2xl border border-border bg-white p-8 text-center">
          <p className="text-lg font-semibold text-[#121826]">{t('cart.empty')}</p>
          <p className="mt-1 text-sm text-muted-foreground">{t('cart.emptyDesc')}</p>
          <Button asChild className="mt-5"><Link to="/shop">{t('nav.shop')}</Link></Button>
        </div>
      </div>
    );
  }

  const busy = loading || bkashLoading || redirecting;
  // Submission stays disabled while the phone field is known-bad; the rest of
  // checkout keeps working so nothing the customer typed is lost.
  const submitDisabled = busy || phoneBlocksSubmit;
  // The amount goes on the button itself: the last thing read before the tap
  // should be what it costs, not a total that lives further up the page.
  const baseCta = payment === 'bkash' && bkashMerchantMode ? t('checkout.bkashPay') : payment === 'cod' ? t('checkout.codCta', { amount: fmt.price(payable) }) : t('checkout.confirm');
  // Two distinct waits, said out loud: the order being created, then the
  // payment page being opened. A single "processing…" through both reads as a
  // frozen button on a slow connection and invites a second tap.
  const ctaLabel = redirecting ? t('checkout.openingPayment')
    : bkashLoading ? t('checkout.bkashProcessing')
    : loading ? t('checkout.creatingOrder')
    : payment === 'cod' ? baseCta : `${baseCta} · ${fmt.price(payable)}`;
  const hasFieldErrors = Object.values(errors).some(Boolean);

  return (
    <>
      {!embedded && (
        <Helmet>
          <title>Checkout | I Mega Mart</title>
          <meta name="robots" content="noindex, nofollow" />
        </Helmet>
      )}

      <div className={embedded ? '' : 'container max-w-6xl py-4 pb-44 md:py-10 lg:pb-16'}>
        {!embedded && <nav aria-label="Breadcrumb" className="mb-4 flex items-center gap-1.5 text-sm text-muted-foreground">
          <Link to={buyNowMode ? '/shop' : '/cart'} className="tap-safe tap-safe-x inline-flex min-h-6 min-w-6 items-center justify-center hover:text-foreground">
            {buyNowMode ? t('nav.shop') : t('nav.cart')}
          </Link>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
          <span className="font-medium text-foreground" aria-current="page">{t('checkout.title')}</span>
        </nav>}
        {/* Inside a product page the product name is the h1. */}
        {embedded ? <h2 className="mb-5">{t('checkout.title')}</h2> : <h1 className="mb-5">{t('checkout.title')}</h1>}

        {/* grid-cols-1, not a bare grid: without it the single phone column grows to
            its widest content (~378px) and html/body's overflow-x:hidden cuts the
            right edge of every field and price off on phones narrower than that. */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(360px,0.85fr)] lg:gap-0 lg:overflow-hidden lg:rounded-[20px] lg:border lg:border-border lg:bg-white lg:shadow-[0_18px_50px_-24px_rgba(18,24,38,0.25)]">
          <div className="space-y-7 lg:p-8">
            {paymentCancelled && !apiError && (
              <div role="status" className="flex gap-2 rounded-lg border border-warning/40 bg-warning/5 p-3 text-[15px]">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
                {t('checkout.paymentCancelled')}
              </div>
            )}
            <div ref={errorSummaryRef} tabIndex={-1} className="outline-none" aria-live="assertive">
              {(apiError || hasFieldErrors) && (
                <div role="alert" className="flex gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-[15px] text-destructive">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                  <span>
                    {apiError || t('error.fixFields')}
                    {maybeReceived && (
                      <> <Link to="/track-order" className="font-semibold underline underline-offset-4">{t('error.checkTrackOrder')}</Link></>
                    )}
                  </span>
                </div>
              )}
            </div>

            <input type="text" name="website_url" value={honeypot} onChange={(e) => setHoneypot(e.target.value)}
              className="absolute -left-[9999px] h-0 w-0 opacity-0" tabIndex={-1} autoComplete="off" aria-hidden="true" />

            {/* No cards and no numbered steps. A checkout that is one column
                of fields does not need boxes drawn around parts of itself —
                the headings already say where one answer ends and the next
                begins, and every border was another line competing with the
                form for attention. */}

            <form id="checkout-form" noValidate onSubmit={(e) => { e.preventDefault(); void handleSubmit(); }} className="space-y-7">
              <div className="checkout-fields" onBlur={lead.onFieldBlur}>
                <DeliveryFields
                  idPrefix="co" form={{ ...form, zone }} errors={errors} onChange={handleChange}
                  onToggle={handleToggle}
                  onFocus={handleFormFocus} onPhoneBlur={() => setPhoneTouched(true)}
                  onDistrictChange={handleDistrictChange}
                  onZoneChange={handleZoneChange} deliveryCharges={zonePrices}
                  disabledZones={insideBlocked ? ['inside_dhaka'] : []}
                />
              </div>

              <section aria-labelledby="co-step-2">
                <h2 id="co-step-2" className="mb-1 text-lg font-semibold tracking-tight text-[#121826]">{t('checkout.paymentTitle')}</h2>
                <p className="mb-3 flex items-center gap-1.5 text-sm text-muted-foreground">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                  {t('checkout.paymentSecure')}
                </p>
                <PaymentMethodPicker
                  name="co-payment" options={paymentChoices} value={payment} codBlocked={codBlocked}
                  bkashGateway={bkashMerchantMode}
                  onChange={(m) => { setPayment(m); setWalletErrors({}); }}
                />
                {isWalletMethod(payment) && !(payment === 'bkash' && bkashMerchantMode) && (
                  <div className="mt-4">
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
                  </div>
                )}
              </section>

              <div className="checkout-fields">
                <BillingFields idPrefix="co" form={form} errors={errors} onChange={handleChange}
                  onToggle={handleToggle} onFocus={handleFormFocus} />
              </div>

              <div>
                <div className="mfield mfield--tall checkout-fields">
                  <textarea id="co-note" name="order-note" rows={2} maxLength={500} placeholder=" "
                    value={note} onChange={(e) => setNote(e.target.value)} className="mfield-control resize-y" />
                  <label htmlFor="co-note" className="mfield-label">{t('checkout.note')}</label>
                </div>
                <p className="mt-1 text-right text-xs text-muted-foreground tabular-nums">{fmt.number(note.length)} / {fmt.number(500)}</p>
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 text-sm text-muted-foreground">
                <input id="co-terms" type="checkbox" checked={termsAgreed} onChange={(e) => setTermsAgreed(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-primary" />
                <span>{t('checkout.termsAgree')} (<Link to="/terms" className="font-medium text-foreground underline underline-offset-4">{t('footer.terms')}</Link> {t('checkout.agreeAnd')} <Link to="/return-policy" className="font-medium text-foreground underline underline-offset-4">{t('footer.returnPolicy')}</Link>)</span>
              </label>
              <Button type="submit" size="lg" className="hidden h-14 w-full rounded-xl bg-[#121826] text-base font-semibold shadow-none hover:bg-primary lg:inline-flex" disabled={submitDisabled} aria-busy={busy || undefined}>
                {busy && <Loader2 className="animate-spin" aria-hidden="true" />}{ctaLabel}
              </Button>
              <p className="flex items-center justify-center gap-1.5 text-center text-[13px] text-muted-foreground">
                <ShieldCheck className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                <span>{t('checkout.trustLine')}{contactInfo?.phone ? <> • {t('checkout.hotline')} <a href={`tel:${contactInfo.phone}`} className="whitespace-nowrap font-semibold text-foreground tabular-nums">{contactInfo.phone}</a></> : null}</span>
              </p>
            </form>
          </div>

          <aside className="order-first lg:order-none lg:sticky lg:top-24 lg:self-stretch" aria-labelledby="co-summary">
            <div className="h-full rounded-2xl border border-border bg-[#F6F7F9] p-5 md:p-7 lg:rounded-none lg:border-0 lg:border-l">
              <h2 id="co-summary" className="sr-only">{t('checkout.summary')}</h2>
            <section aria-labelledby="co-review" className="mb-5">
              <h2 id="co-review" className="mb-3 text-lg font-semibold tracking-tight text-[#121826]">{t('checkout.summary')} ({t('cart.items', { count: fmt.number(itemCount) })})</h2>
              <ul className="divide-y divide-border">
                {items.map((item, idx) => (
                  <li key={`${item.product.id}-${idx}`} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                    <span className="relative shrink-0"><OptimizedImage src={item.product.images[0]} alt="" widths={[128]} sizes="64px" fit="cover" placeholder={false} className="aspect-square h-16 w-16 overflow-hidden rounded-xl border border-border bg-photo" /><span className="absolute -right-2 -top-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-[#121826] px-1 text-xs font-bold text-white ring-2 ring-white">{fmt.number(item.quantity)}</span></span>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-[15px] font-medium leading-snug">{item.product.name}</p>
                      {(item.selectedVariant?.size || item.selectedVariant?.color) && (
                        <p className="text-sm text-muted-foreground">{[item.selectedVariant.size, item.selectedVariant.color].filter(Boolean).join(' / ')}</p>
                      )}
                      <p className="text-sm text-muted-foreground tabular-nums">{fmt.price(item.product.price)} {t('cart.each')}</p>
                      <div className="mt-1.5 flex items-center gap-2">
                        <span className="inline-flex items-center rounded-lg border border-border">
                          <button type="button" aria-label="-" className="flex h-9 w-9 items-center justify-center disabled:opacity-40" disabled={embedded} onClick={() => changeQty(item, item.quantity - 1)}><Minus className="h-4 w-4" aria-hidden="true" /></button>
                          <span className="min-w-7 text-center text-[15px] font-semibold tabular-nums">{fmt.number(item.quantity)}</span>
                          <button type="button" aria-label="+" className="flex h-9 w-9 items-center justify-center disabled:opacity-40" disabled={embedded} onClick={() => changeQty(item, item.quantity + 1)}><Plus className="h-4 w-4" aria-hidden="true" /></button>
                        </span>
                        {!embedded && (
                          <button type="button" aria-label={t('cart.removeShort')} className="ml-auto flex h-9 w-9 items-center justify-center text-muted-foreground hover:text-destructive" onClick={() => changeQty(item, 0)}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 text-[15px] font-semibold tabular-nums">{fmt.price(item.product.price * item.quantity)}</span>
                  </li>
                ))}
              </ul>
            </section>

              <section className="mb-5 border-t border-border pt-5">
                <CouponField idPrefix="co" />
              </section>
              {appliedCoupon && <p className="mb-2 text-sm font-medium text-success">{t('cart.couponApplied', { code: appliedCoupon.code })}</p>}
              <OrderTotals subtotal={subtotal} discount={couponDiscount} delivery={delivery} zone={zone} deliveryKnown={deliveryKnown} />
              {zone && <p className="mt-2 text-sm font-medium text-foreground" role="status">{zone === 'inside_dhaka' ? t('checkout.deliveryEstimateDhaka') : t('checkout.deliveryEstimateOutside')}</p>}
              <p className="mt-3 text-sm text-muted-foreground">{t('checkout.serverConfirm')}</p>
            </div>
          </aside>

          {/* After the summary, not before it. On a phone these columns stack,
              so sitting between the form and the total put a "add another
              product" card at exactly the moment the customer was deciding to
              pay. As a third grid child it lands under the form on desktop and
              below the summary on a phone. */}
          {upsellProducts.length > 0 && (
            <section className="surface p-4 md:p-6"><CheckoutUpsell products={upsellProducts} onAdd={handleUpsellAdd} /></section>
          )}
        </div>
      </div>

      {/* Phone/tablet action bar (the tab bar is hidden on this route). Embedded in a
          product page it sits in normal flow under the form instead. */}
      <div data-sticky-bar className={embedded ? 'mt-4 rounded-card border border-border bg-card p-4 lg:hidden' : 'fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card px-4 pt-3 pb-[max(env(safe-area-inset-bottom),12px)] shadow-overlay lg:hidden'}>
        <div className="mx-auto max-w-2xl">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <span className="text-sm text-muted-foreground">{includesDelivery ? t('checkout.total') : t('checkout.totalExclDelivery')}</span>
            <span className="text-lg font-bold tabular-nums">{fmt.price(payable)}</span>
          </div>
          <Button type="submit" form="checkout-form" size="lg" className="h-14 w-full rounded-xl bg-[#121826] text-base font-semibold shadow-none hover:bg-primary" disabled={submitDisabled} aria-busy={busy || undefined}>
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}{ctaLabel}
          </Button>
          <p className="mt-1.5 text-center text-xs text-muted-foreground">{t('checkout.trustLine')}{contactInfo?.phone ? <> • {t('checkout.hotline')} <span className="whitespace-nowrap">{contactInfo.phone}</span></> : null}</p>
        </div>
      </div>
    </>
  );
}
