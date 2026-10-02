import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { getErrorMessage } from '@/lib/errors';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { toast } from 'sonner';
import { ChevronRight, AlertTriangle, Loader2 } from 'lucide-react';
import { createOrder as createOrderApi, ApiError } from '@/services/api';
import { useCart, getAvailableStock, computeCouponDiscount } from '@/contexts/CartContext';
import { useProducts } from '@/hooks/useProducts';
import { useDeliveryCharges, usePaymentGateways, type PaymentMethodId } from '@/hooks/useSettings';
import { Button } from '@/components/ui/button';
import OptimizedImage from '@/components/ui/optimized-image';
import CheckoutUpsell from '@/components/conversion/CheckoutUpsell';
import { DeliveryFields, PaymentMethodPicker, OrderTotals, WalletPaymentPanel, FIELD_ORDER, validateDelivery, validateWalletPayment, friendlyOrderError, payableAmount, type FieldErrors, type WalletPaymentValues, type WalletFieldErrors } from '@/components/checkout/CheckoutFields';
import { isWalletMethod, normalizeTxnId, paymentOptions } from '@/lib/paymentMethods';
import { evaluatePhoneField } from '@/lib/phone';
import { useSiteSettings } from '@/lib/siteSettings';
import { trackPurchase, trackInitiateCheckout, trackAddPaymentInfo, trackAddShippingInfo, toGA4Item } from '@/lib/pixelEvents';
import { trackFormStarted, trackFormCompleted, trackCheckoutError } from '@/lib/funnelTracking';
import { sanitizeHTML, sanitizePhone, isHoneypotFilled } from '@/lib/security';
import { checkPhone, shouldBlockCOD, recordOrder, type FraudRecord } from '@/lib/fraudChecker';
import { createBkashPayment, storePendingOrder } from '@/services/bkashService';
import { storePayPulsePending } from '@/services/paypulseService';
import { getBkashPaymentType } from '@/services/paymentConfig';
import { zoneForArea, type Area, type DeliveryZone } from '@/lib/areas';
import { loadBuyNowItem, clearBuyNowItem } from '@/lib/buyNowItem';
import { getClickIds } from '@/lib/clickIds';
import CouponField from '@/components/checkout/CouponField';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { loadCheckoutDraft, saveCheckoutDraft, clearCheckoutDraft, normalizeBdPhone, BD_MOBILE_RE, type CheckoutDraft } from '@/lib/checkoutDraft';
import { useCheckoutLeadCapture } from '@/hooks/useCheckoutLeadCapture';
import type { CartItem, Product } from '@/types';

export default function CheckoutPage() {
  const {
    items: cartItems, subtotal: cartSubtotal, couponDiscount: cartCouponDiscount,
    getDeliveryCharge, deliveryKnown, clearCart, appliedCoupon, addToCart,
  } = useCart();
  const { data: allProducts = [] } = useProducts();
  const [searchParams] = useSearchParams();
  // Buy Now is this same page priced for one line instead of the cart, so the
  // form, validation, fraud checks and payment handling stay in one place.
  const buyNowMode = searchParams.get('mode') === 'buynow';
  // Where PayPulse sends a customer who backed out of the payment page. Their
  // cart was deliberately left intact, so this is a notice, not an error — the
  // order exists and is simply unpaid.
  const paymentCancelled = searchParams.get('payment') === 'cancelled';
  useDeliveryCharges();

  // Only the identity is stored; price, name and stock come from the catalogue
  // on every render, so a tab left open cannot check out at a stale price.
  const buyNowLine = useMemo<CartItem | null>(() => {
    if (!buyNowMode) return null;
    const stored = loadBuyNowItem();
    if (!stored) return null;
    const product = allProducts.find((p) => p.id === stored.productId);
    if (!product) return null;
    const variant = stored.size || stored.color
      ? { ...(stored.size ? { size: stored.size } : {}), ...(stored.color ? { color: stored.color } : {}) }
      : undefined;
    const available = getAvailableStock(product, variant);
    if (available <= 0) return null;
    return { product, quantity: Math.min(stored.quantity, available), selectedVariant: variant };
  }, [buyNowMode, allProducts]);

  // Memoised: this array is an effect dependency, and a fresh one each render
  // would re-fire the begin_checkout tracking on every keystroke.
  const items = useMemo(
    () => (buyNowMode ? (buyNowLine ? [buyNowLine] : []) : cartItems),
    [buyNowMode, buyNowLine, cartItems],
  );
  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotal = buyNowMode
    ? items.reduce((sum, i) => sum + i.product.price * i.quantity, 0)
    : cartSubtotal;
  const couponDiscount = buyNowMode ? computeCouponDiscount(appliedCoupon, subtotal) : cartCouponDiscount;
  // The catalogue has to arrive before a missing product means "gone".
  const catalogueReady = allProducts.length > 0;
  const { data: gateways } = usePaymentGateways();
  const siteSettings = useSiteSettings();
  // Every brand is shown; unavailable ones are marked and cannot be chosen.
  const paymentChoices = paymentOptions(gateways, siteSettings.payment);
  const methods = paymentChoices.filter((o) => o.available).map((o) => o.id);
  const navigate = useNavigate();
  const { t } = useI18n();
  const fmt = useFormat();
  const [form, setForm] = useState<CheckoutDraft>(loadCheckoutDraft);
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
  const phoneBlocksSubmit = serverPhoneError !== ''
    || phoneVerdict.verdict === 'invalid' || phoneVerdict.verdict === 'blocked';
  const trackedCheckout = useRef(false);
  const formStarted = useRef(false);
  const submittingRef = useRef(false);
  const placedRef = useRef(false);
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
  useEffect(() => {
    if (items.length > 0 || placedRef.current) return;
    if (buyNowMode && !catalogueReady) return;
    navigate(buyNowMode ? '/shop' : '/cart', { replace: true });
  }, [items.length, buyNowMode, catalogueReady, navigate]);

  useEffect(() => { saveCheckoutDraft(form); }, [form]);

  useEffect(() => {
    getBkashPaymentType().then((type) => setBkashMerchantMode(type === 'merchant')).catch(() => {});
    if (items.length > 0 && !trackedCheckout.current) {
      const ecomItems = items.map((i) => toGA4Item({ id: i.product.id, name: i.product.name, price: i.product.price, category: i.product.category }, i.quantity));
      trackInitiateCheckout(subtotal, itemCount, ecomItems);
      // begin_checkout click is tracked on the cart page button — not here (avoids duplicates).
      trackedCheckout.current = true;
    }
  }, [items, subtotal, itemCount]);

  const methodsKey = methods.join(',');
  useEffect(() => {
    const allowed = methods.filter((m) => !(m === 'cod' && codBlocked));
    if (allowed.length && !allowed.includes(payment)) setPayment(allowed[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [methodsKey, codBlocked, payment]);

  const delivery = getDeliveryCharge(form.zone);
  // What each card actually costs *this* order — getDeliveryCharge() applies the
  // free-delivery threshold, so a qualifying cart shows ৳0 on both cards rather
  // than advertising a charge the total then contradicts.
  const insideDhakaPrice = getDeliveryCharge('inside_dhaka');
  const outsideDhakaPrice = getDeliveryCharge('outside_dhaka');
  const zonePrices = insideDhakaPrice !== null && outsideDhakaPrice !== null
    ? { insideDhaka: insideDhakaPrice, outsideDhaka: outsideDhakaPrice }
    : null;
  const { amount: payable, includesDelivery } = payableAmount({ subtotal, discount: couponDiscount, delivery, zone: form.zone, deliveryKnown });
  const orderTotal = Math.max(0, subtotal - couponDiscount + (delivery ?? 0));

  const cartIds = new Set(items.map((i) => i.product.id));
  const cartCategories = new Set(items.map((i) => i.product.categorySlug));
  const upsellProducts = allProducts.filter((p) => cartCategories.has(p.categorySlug) && !cartIds.has(p.id) && p.stock > 0 && !p.variants?.some((v) => v.size || v.color)).slice(0, 3);

  const handleFormFocus = useCallback(() => {
    if (!formStarted.current) { trackFormStarted('checkout'); formStarted.current = true; }
  }, []);

  const ecomItems = () => items.map((i) => toGA4Item({ id: i.product.id, name: i.product.name, price: i.product.price, category: i.product.category }, i.quantity));

  const handleChange = (field: keyof CheckoutDraft, value: string) => {
    setForm((f) => ({ ...f, [field]: value }));
    // The phone error is owned by the verdict effect below — clearing it here
    // would wipe a still-valid warning whenever the message text happens to be
    // the same before and after an edit.
    if (field !== 'phone') setErrors((e) => ({ ...e, [field]: undefined }));
    setApiError('');
    if (field === 'phone') {
      setPhoneTouched(false);     // stop judging until they finish or leave the field
      setServerPhoneError('');    // a changed number deserves a fresh verdict
      const clean = normalizeBdPhone(value);
      if (BD_MOBILE_RE.test(clean)) {
        setFraudRecord(checkPhone(clean));
        setCodBlocked(shouldBlockCOD(clean));
        fetch('/api/fraud-check.php', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: clean }),
        }).then((res) => (res.ok ? res.json() : null)).then((json) => { if (json?.codBlocked) setCodBlocked(true); }).catch(() => {});
      } else {
        setFraudRecord(null);
        setCodBlocked(false);
      }
    }
  };

  /**
   * Choosing a thana fills the district and pre-selects its zone. The zone is
   * still a separate, editable field: auto-detection the customer cannot
   * correct is worse than none.
   */
  const handleAreaSelect = useCallback((area: Area) => {
    const zone = zoneForArea(area.id);
    setForm((f) => ({ ...f, area: area.id, district: area.districtBn, zone }));
    setErrors((e) => ({ ...e, area: undefined, zone: undefined }));
    setApiError('');
    trackAddShippingInfo(ecomItems(), subtotal, zone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotal, items]);

  const handleAreaClear = useCallback(() => {
    setForm((f) => (f.area ? { ...f, area: '', district: '', zone: '' } : f));
  }, []);

  const handleZoneChange = useCallback((zone: DeliveryZone) => {
    setForm((f) => ({ ...f, zone }));
    setErrors((e) => ({ ...e, zone: undefined }));
    trackAddShippingInfo(ecomItems(), subtotal, zone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotal, items]);

  const handleUpsellAdd = (product: Product) => {
    if (addToCart(product)) toast.success(t('toast.added'));
    else toast.error(t('toast.stockLimit'));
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
      errorSummaryRef.current?.focus();
      if (targetId) document.getElementById(targetId)?.focus();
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
    const fieldErrors = validateDelivery(form, t);
    if (Object.keys(fieldErrors).length) {
      fail(fieldErrors);
      trackCheckoutError('validation', Object.values(fieldErrors).join(', '), orderTotal);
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

    trackAddPaymentInfo(orderTotal, payment, ecomItems());

    const f: CheckoutDraft = {
      name: sanitizeHTML(form.name.trim()),
      phone: sanitizePhone(normalizeBdPhone(form.phone)),
      area: form.area,
      district: sanitizeHTML(form.district),
      zone: form.zone,
      address: sanitizeHTML(form.address.trim()),
    };
    // Client reference — orders.php generates the real unique order ID.
    const clientRef = 'IM' + Date.now().toString().slice(-8);
    const lineItems = items.map((i) => ({
      productId: i.product.id,
      productName: i.product.name,
      quantity: i.quantity,
      price: i.product.price,
      variant: i.selectedVariant ? [i.selectedVariant.size, i.selectedVariant.color].filter(Boolean).join(' / ') : undefined,
    }));
    const orderData = {
      orderId: clientRef, customerName: f.name, customerPhone: f.phone,
      district: f.district, area: f.area, address: f.address,
      items: lineItems, subtotal, delivery: delivery ?? 0, discount: couponDiscount, total: orderTotal, payment,
      couponCode: appliedCoupon?.code, status: 'pending', createdAt: new Date().toISOString(),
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
      try {
        const created = await createOrderApi({ ...orderData, paymentMode: 'gateway' });
        if (!created || created.success === false || !created.orderId) {
          setApiError(String((created as Record<string, unknown> | undefined)?.error ?? '') || t('error.orderFailed'));
          setBkashLoading(false);
          return;
        }
        const serverOrderId = String(created.orderId);
        lead.finish(); // the order exists now; this draft is complete
        const result = await createBkashPayment(serverOrderId);
        if (result.data?.bkashURL) {
          storePendingOrder({
            ...orderData,
            orderId: serverOrderId,
            total: Number(created.total ?? orderTotal),
            delivery: Number(created.delivery ?? delivery ?? 0),
            discount: Number(created.discount ?? couponDiscount),
          });
          window.location.href = result.data.bkashURL;
          return;
        }
        throw new Error('bKash URL missing');
      } catch (err) {
        if (err instanceof ApiError && err.field === 'phone') {
          setServerPhoneError(err.message);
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
        storePayPulsePending({
          orderId: confirmedOrderId,
          customerName: f.name, customerPhone: f.phone, district: f.district, address: f.address,
          items: summaryItems,
          subtotal: confirmedTotal - confirmedDelivery + confirmedDiscount,
          delivery: confirmedDelivery, discount: confirmedDiscount, total: confirmedTotal, payment,
          couponCode: appliedCoupon?.code,
          buyNow: buyNowMode,
          eventId: typeof apiResult?.eventId === 'string' ? apiResult.eventId : undefined,
          itemsValue: typeof apiResult?.itemsValue === 'number' ? apiResult.itemsValue : undefined,
        });
        // The cart is NOT emptied here — the same rule bKash already follows.
        // Payment can still be cancelled or fail, and a customer sent back to
        // an empty cart has lost their basket for nothing. The confirmation
        // page clears it once the server confirms the payment.
        window.location.href = paypulse.checkoutUrl;
        return;
      }

      recordOrder(f.phone, confirmedTotal);
      // Reuse the backend's event identity so the browser and server copies
      // deduplicate. Without it Meta/TikTok count this purchase twice.
      trackPurchase(
        confirmedOrderId, confirmedTotal,
        items.map((i) => ({
          id: i.product.id, quantity: i.quantity, name: i.product.name,
          price: i.product.price, category: i.product.category,
          // Same label add_to_cart and the order line already use.
          variant: i.selectedVariant
            ? [i.selectedVariant.size, i.selectedVariant.color].filter(Boolean).join(' / ') || undefined
            : undefined,
        })),
        confirmedDelivery, appliedCoupon?.code,
        { name: f.name, phone: f.phone, district: f.district },
        typeof apiResult?.eventId === 'string' ? apiResult.eventId : undefined,
        typeof apiResult?.itemsValue === 'number' ? apiResult.itemsValue : undefined,
      );

      placedRef.current = true;
      lead.finish(); // before clearCart(), so an empty cart is not read as "discard"
      if (buyNowMode) clearBuyNowItem(); else clearCart();
      clearCheckoutDraft();
      navigate('/order-confirmed', {
        state: {
          orderId: confirmedOrderId, customerName: f.name, customerPhone: f.phone, district: f.district, address: f.address,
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
      setApiError(friendlyOrderError(getErrorMessage(err), t));
      trackCheckoutError('api', getErrorMessage(err) || 'Order creation failed', orderTotal);
      window.requestAnimationFrame(() => errorSummaryRef.current?.focus());
    } finally {
      setLoading(false);
      submittingRef.current = false;
    }
  };

  if (items.length === 0) return null;

  const busy = loading || bkashLoading || redirecting;
  // Submission stays disabled while the phone field is known-bad; the rest of
  // checkout keeps working so nothing the customer typed is lost.
  const submitDisabled = busy || phoneBlocksSubmit;
  // The amount goes on the button itself: the last thing read before the tap
  // should be what it costs, not a total that lives further up the page.
  const baseCta = payment === 'bkash' && bkashMerchantMode ? t('checkout.bkashPay') : t('checkout.confirm');
  // Two distinct waits, said out loud: the order being created, then the
  // payment page being opened. A single "processing…" through both reads as a
  // frozen button on a slow connection and invites a second tap.
  const ctaLabel = redirecting ? t('checkout.openingPayment')
    : bkashLoading ? t('checkout.bkashProcessing')
    : loading ? t('checkout.creatingOrder')
    : `${baseCta} · ${fmt.price(payable)}`;
  const hasFieldErrors = Object.values(errors).some(Boolean);

  return (
    <>
      <Helmet>
        <title>চেকআউট | I Mega Mart</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>

      <div className="container py-4 pb-44 md:py-8 lg:pb-12">
        <nav aria-label="Breadcrumb" className="mb-4 flex items-center gap-1.5 text-sm text-muted-foreground">
          <Link to={buyNowMode ? '/shop' : '/cart'} className="tap-safe tap-safe-x inline-flex min-h-6 min-w-6 items-center justify-center hover:text-foreground">
            {buyNowMode ? t('nav.shop') : t('nav.cart')}
          </Link>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
          <span className="font-medium text-foreground" aria-current="page">{t('checkout.title')}</span>
        </nav>
        <h1 className="mb-5">{t('checkout.title')}</h1>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-10">
          <div className="space-y-5">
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
                  {apiError || t('error.fixFields')}
                </div>
              )}
            </div>

            <input type="text" name="website_url" value={honeypot} onChange={(e) => setHoneypot(e.target.value)}
              className="absolute -left-[9999px] h-0 w-0 opacity-0" tabIndex={-1} autoComplete="off" aria-hidden="true" />

            <form id="checkout-form" noValidate onSubmit={(e) => { e.preventDefault(); void handleSubmit(); }} className="space-y-5">
              <section className="surface p-4 md:p-6" aria-labelledby="co-step-1">
                <h2 id="co-step-1" className="mb-4 flex items-center gap-2.5 text-lg font-semibold">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-foreground text-sm font-bold text-background" aria-hidden="true">{fmt.number(1)}</span>
                  {t('checkout.stepDetails')}
                </h2>
                <div onBlur={lead.onFieldBlur}>
                  <DeliveryFields
                    idPrefix="co" form={form} errors={errors} onChange={handleChange}
                    onFocus={handleFormFocus} onPhoneBlur={() => setPhoneTouched(true)}
                    onAreaSelect={handleAreaSelect} onAreaClear={handleAreaClear}
                    onZoneChange={handleZoneChange} deliveryCharges={zonePrices}
                  />
                </div>
              </section>

              <section className="surface p-4 md:p-6">
                <CouponField idPrefix="co" />
              </section>

              <section className="surface p-4 md:p-6" aria-labelledby="co-step-2">
                <h2 id="co-step-2" className="mb-4 flex items-center gap-2.5 text-lg font-semibold">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-foreground text-sm font-bold text-background" aria-hidden="true">{fmt.number(2)}</span>
                  {t('checkout.stepPayment')}
                </h2>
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
            </form>

          </div>

          <aside className="lg:sticky lg:top-24 lg:self-start" aria-labelledby="co-summary">
            <div className="surface p-4 md:p-6">
              <h2 id="co-summary" className="mb-4 text-lg font-semibold">{t('checkout.summary')} ({t('cart.items', { count: fmt.number(itemCount) })})</h2>
              <ul className="mb-4 max-h-[320px] space-y-3 overflow-y-auto">
                {items.map((item, idx) => (
                  <li key={`${item.product.id}-${idx}`} className="flex gap-3">
                    <OptimizedImage src={item.product.images[0]} alt="" widths={[128]} sizes="64px" fit="contain" placeholder={false} className="h-16 w-16 shrink-0 rounded-md border border-border bg-white" />
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-[15px] font-medium leading-snug">{item.product.name}</p>
                      {(item.selectedVariant?.size || item.selectedVariant?.color) && (
                        <p className="text-sm text-muted-foreground">{[item.selectedVariant.size, item.selectedVariant.color].filter(Boolean).join(' / ')}</p>
                      )}
                      <p className="text-sm text-muted-foreground tabular-nums">{fmt.number(item.quantity)} × {fmt.price(item.product.price)}</p>
                    </div>
                    <span className="shrink-0 text-[15px] font-semibold tabular-nums">{fmt.price(item.product.price * item.quantity)}</span>
                  </li>
                ))}
              </ul>
              {appliedCoupon && <p className="mb-2 text-sm font-medium text-success">{t('cart.couponApplied', { code: appliedCoupon.code })}</p>}
              <OrderTotals subtotal={subtotal} discount={couponDiscount} delivery={delivery} zone={form.zone} deliveryKnown={deliveryKnown} className="border-t border-border pt-4" />
              <p className="mt-3 text-sm text-muted-foreground">{t('checkout.serverConfirm')}</p>
              <Button type="submit" form="checkout-form" size="lg" className="mt-5 hidden w-full lg:inline-flex" disabled={submitDisabled} aria-busy={busy || undefined}>
                {busy && <Loader2 className="animate-spin" aria-hidden="true" />}{ctaLabel}
              </Button>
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

      {/* Phone/tablet action bar (the tab bar is hidden on this route). */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background px-4 pt-3 pb-[max(env(safe-area-inset-bottom),12px)] shadow-overlay lg:hidden">
        <div className="mx-auto max-w-2xl">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <span className="text-sm text-muted-foreground">{includesDelivery ? t('checkout.total') : t('checkout.totalExclDelivery')}</span>
            <span className="text-lg font-bold tabular-nums">{fmt.price(payable)}</span>
          </div>
          <Button type="submit" form="checkout-form" size="lg" className="w-full" disabled={submitDisabled} aria-busy={busy || undefined}>
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}{ctaLabel}
          </Button>
        </div>
      </div>
    </>
  );
}
