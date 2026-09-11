import { useState, useEffect, useRef, useCallback } from 'react';
import { getErrorMessage } from '@/lib/errors';
import { useNavigate, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { toast } from 'sonner';
import { ChevronRight, AlertTriangle, Loader2 } from 'lucide-react';
import { createOrder as createOrderApi } from '@/services/api';
import { useCart } from '@/contexts/CartContext';
import { useProducts } from '@/hooks/useProducts';
import { useDeliveryCharges, usePaymentGateways, availablePaymentMethods, type PaymentMethodId } from '@/hooks/useSettings';
import { Button } from '@/components/ui/button';
import OptimizedImage from '@/components/ui/optimized-image';
import CheckoutUpsell from '@/components/conversion/CheckoutUpsell';
import { DeliveryFields, PaymentMethodPicker, OrderTotals, FIELD_ORDER, validateDelivery, friendlyOrderError, payableAmount, type FieldErrors } from '@/components/checkout/CheckoutFields';
import { trackPurchase, trackInitiateCheckout, trackAddPaymentInfo, trackAddShippingInfo, toGA4Item } from '@/lib/pixelEvents';
import { trackFormStarted, trackFormCompleted, trackCheckoutError } from '@/lib/funnelTracking';
import { sanitizeHTML, sanitizePhone, isHoneypotFilled } from '@/lib/security';
import { checkPhone, shouldBlockCOD, recordOrder, type FraudRecord } from '@/lib/fraudChecker';
import { createBkashPayment, storePendingOrder } from '@/services/bkashService';
import { getBkashPaymentType } from '@/services/paymentConfig';
import { isDhakaDistrict } from '@/lib/districts';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { loadCheckoutDraft, saveCheckoutDraft, clearCheckoutDraft, normalizeBdPhone, BD_MOBILE_RE, type CheckoutDraft } from '@/lib/checkoutDraft';
import type { Product } from '@/types';

export default function CheckoutPage() {
  const { items, subtotal, couponDiscount, getDeliveryCharge, deliveryKnown, clearCart, itemCount, appliedCoupon, addToCart } = useCart();
  const { data: allProducts = [] } = useProducts();
  const { data: gateways } = usePaymentGateways();
  useDeliveryCharges();
  const methods = availablePaymentMethods(gateways);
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
  const trackedCheckout = useRef(false);
  const formStarted = useRef(false);
  const submittingRef = useRef(false);
  const placedRef = useRef(false);
  const errorSummaryRef = useRef<HTMLDivElement>(null);

  // Empty cart → back to cart (but not after a successful order is being shown).
  useEffect(() => {
    if (items.length === 0 && !placedRef.current) navigate('/cart', { replace: true });
  }, [items.length, navigate]);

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

  const delivery = form.district ? getDeliveryCharge(form.district) : null;
  const { amount: payable, includesDelivery } = payableAmount({ subtotal, discount: couponDiscount, delivery, district: form.district, deliveryKnown });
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
    setErrors((e) => ({ ...e, [field]: undefined }));
    setApiError('');
    if (field === 'district' && value) trackAddShippingInfo(ecomItems(), subtotal, isDhakaDistrict(value) ? 'inside_dhaka' : 'outside_dhaka');
    if (field === 'phone') {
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

  const handleUpsellAdd = (product: Product) => {
    if (addToCart(product)) toast.success(t('toast.added'));
    else toast.error(t('toast.stockLimit'));
  };

  const fail = (fieldErrors: FieldErrors) => {
    setErrors(fieldErrors);
    const first = FIELD_ORDER.find((f) => fieldErrors[f]);
    window.requestAnimationFrame(() => {
      errorSummaryRef.current?.focus();
      if (first) document.getElementById(`co-${first}`)?.focus();
    });
  };

  const handleSubmit = async () => {
    if (isHoneypotFilled(honeypot) || submittingRef.current || loading || bkashLoading) return;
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

    trackAddPaymentInfo(orderTotal, payment, ecomItems());

    const f: CheckoutDraft = {
      name: sanitizeHTML(form.name.trim()),
      phone: sanitizePhone(normalizeBdPhone(form.phone)),
      district: sanitizeHTML(form.district),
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
      orderId: clientRef, customerName: f.name, customerPhone: f.phone, district: f.district, address: f.address,
      items: lineItems, subtotal, delivery: delivery ?? 0, discount: couponDiscount, total: orderTotal, payment,
      couponCode: appliedCoupon?.code, status: 'pending', createdAt: new Date().toISOString(),
    };

    if (payment === 'bkash' && bkashMerchantMode) {
      setBkashLoading(true);
      setApiError('');
      try {
        const result = await createBkashPayment(orderTotal, clientRef);
        if (result.data?.bkashURL) {
          storePendingOrder({ ...orderData, couponCode: appliedCoupon?.code });
          window.location.href = result.data.bkashURL;
          return;
        }
        throw new Error('bKash URL missing');
      } catch (err) {
        setApiError(friendlyOrderError(getErrorMessage(err), t));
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
      const confirmedOrderId = String(apiResult?.orderId || clientRef);
      const confirmedTotal = Number(apiResult?.total ?? orderTotal);
      const confirmedDelivery = Number(apiResult?.delivery ?? delivery ?? 0);
      const confirmedDiscount = Number(apiResult?.discount ?? couponDiscount);

      recordOrder(f.phone, confirmedTotal);
      trackPurchase(
        confirmedOrderId, confirmedTotal,
        items.map((i) => ({ id: i.product.id, quantity: i.quantity, name: i.product.name, price: i.product.price, category: i.product.category })),
        confirmedDelivery, appliedCoupon?.code,
        { name: f.name, phone: f.phone, district: f.district },
      );

      placedRef.current = true;
      const summaryItems = items.map((i) => ({
        productName: i.product.name, quantity: i.quantity, price: i.product.price,
        variant: i.selectedVariant ? [i.selectedVariant.size, i.selectedVariant.color].filter(Boolean).join(' / ') : undefined,
        image: i.product.images[0],
      }));
      clearCart();
      clearCheckoutDraft();
      navigate('/order-confirmed', {
        state: {
          orderId: confirmedOrderId, customerName: f.name, customerPhone: f.phone, district: f.district, address: f.address,
          items: summaryItems, subtotal: confirmedTotal - confirmedDelivery + confirmedDiscount,
          delivery: confirmedDelivery, discount: confirmedDiscount, total: confirmedTotal, payment,
        },
      });
    } catch (err) {
      setApiError(friendlyOrderError(getErrorMessage(err), t));
      trackCheckoutError('api', getErrorMessage(err) || 'Order creation failed', orderTotal);
      window.requestAnimationFrame(() => errorSummaryRef.current?.focus());
    } finally {
      setLoading(false);
      submittingRef.current = false;
    }
  };

  if (items.length === 0) return null;

  const busy = loading || bkashLoading;
  const ctaLabel = bkashLoading ? t('checkout.bkashProcessing') : loading ? t('checkout.processing')
    : payment === 'bkash' && bkashMerchantMode ? t('checkout.bkashPay') : t('checkout.confirm');
  const hasFieldErrors = Object.values(errors).some(Boolean);

  return (
    <>
      <Helmet>
        <title>চেকআউট | I Mega Mart</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>

      <div className="container py-4 pb-44 md:py-8 lg:pb-12">
        <nav aria-label="Breadcrumb" className="mb-4 flex items-center gap-1.5 text-sm text-muted-foreground">
          <Link to="/cart" className="hover:text-foreground">{t('nav.cart')}</Link>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
          <span className="font-medium text-foreground" aria-current="page">{t('checkout.title')}</span>
        </nav>
        <h1 className="mb-5">{t('checkout.title')}</h1>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-10">
          <div className="space-y-5">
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
                <DeliveryFields idPrefix="co" form={form} errors={errors} onChange={handleChange} onFocus={handleFormFocus} />
              </section>

              <section className="surface p-4 md:p-6" aria-labelledby="co-step-2">
                <h2 id="co-step-2" className="mb-4 flex items-center gap-2.5 text-lg font-semibold">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-foreground text-sm font-bold text-background" aria-hidden="true">{fmt.number(2)}</span>
                  {t('checkout.stepPayment')}
                </h2>
                <PaymentMethodPicker name="co-payment" methods={methods} value={payment} onChange={setPayment} codBlocked={codBlocked} />
              </section>
            </form>

            {upsellProducts.length > 0 && (
              <section className="surface p-4 md:p-6"><CheckoutUpsell products={upsellProducts} onAdd={handleUpsellAdd} /></section>
            )}
          </div>

          <aside className="lg:sticky lg:top-24 lg:self-start" aria-labelledby="co-summary">
            <div className="surface p-4 md:p-6">
              <h2 id="co-summary" className="mb-4 text-lg font-semibold">{t('checkout.summary')} ({t('cart.items', { count: fmt.number(itemCount) })})</h2>
              <ul className="mb-4 max-h-[320px] space-y-3 overflow-y-auto">
                {items.map((item, idx) => (
                  <li key={`${item.product.id}-${idx}`} className="flex gap-3">
                    <OptimizedImage src={item.product.images[0]} alt="" widths={[128]} fit="contain" placeholder={false} className="h-16 w-16 shrink-0 rounded-md border border-border bg-white" />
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
              <OrderTotals subtotal={subtotal} discount={couponDiscount} delivery={delivery} district={form.district} deliveryKnown={deliveryKnown} className="border-t border-border pt-4" />
              <p className="mt-3 text-sm text-muted-foreground">{t('checkout.serverConfirm')}</p>
              <Button type="submit" form="checkout-form" size="lg" className="mt-5 hidden w-full lg:inline-flex" disabled={busy} aria-busy={busy || undefined}>
                {busy && <Loader2 className="animate-spin" aria-hidden="true" />}{ctaLabel}
              </Button>
            </div>
          </aside>
        </div>
      </div>

      {/* Phone/tablet action bar (the tab bar is hidden on this route). */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background px-4 pt-3 pb-[max(env(safe-area-inset-bottom),12px)] shadow-overlay lg:hidden">
        <div className="mx-auto max-w-2xl">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <span className="text-sm text-muted-foreground">{includesDelivery ? t('checkout.total') : t('checkout.totalExclDelivery')}</span>
            <span className="text-lg font-bold tabular-nums">{fmt.price(payable)}</span>
          </div>
          <Button type="submit" form="checkout-form" size="lg" className="w-full" disabled={busy} aria-busy={busy || undefined}>
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}{ctaLabel}
          </Button>
        </div>
      </div>
    </>
  );
}
