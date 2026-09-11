import { useState, useEffect, useRef, useCallback } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { useNavigate, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { createOrder as createOrderApi } from '@/services/api';
import { useCart } from '@/contexts/CartContext';
import { useProducts } from '@/hooks/useProducts';
import { ALL_DISTRICTS } from '@/lib/districts';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ChevronRight, AlertTriangle, ShieldAlert, Loader2, ShoppingBag, Lock, Truck, ArrowLeft } from 'lucide-react';
import { z } from 'zod';
import { trackPurchase, trackInitiateCheckout, trackAddPaymentInfo, trackAddShippingInfo, toGA4Item } from '@/lib/pixelEvents';
import { trackBeginCheckoutClick, trackFormStarted, trackFormCompleted, trackCheckoutError } from '@/lib/funnelTracking';
import { sanitizeHTML, sanitizePhone, isHoneypotFilled } from '@/lib/security';
import { checkPhone, shouldBlockCOD, getRiskLevel, recordOrder, type FraudRecord } from '@/lib/fraudChecker';
import { toast } from 'sonner';
import { createBkashPayment, storePendingOrder } from '@/services/bkashService';
import { getBkashPaymentType } from '@/services/paymentConfig';
import bkashIcon from '@/assets/bkash.webp';
import nagadIcon from '@/assets/nagad.webp';
import StockCounter from '@/components/conversion/StockCounter';
import CheckoutUpsell from '@/components/conversion/CheckoutUpsell';
import type { Product } from '@/types';

const schema = z.object({
  name: z.string().trim().min(1, 'নাম দিন').max(100),
  phone: z.string().regex(/^01[3-9]\d{8}$/, 'সঠিক ফোন নম্বর দিন (01XXXXXXXXX)'),
  district: z.string().min(1, 'জেলা নির্বাচন করুন'),
  address: z.string().trim().min(1, 'ঠিকানা লিখুন').max(500),
});

// text-base (16px) on mobile prevents iOS auto-zoom on focus; sm: drops to 14px on tablet+
const inputClass = 'w-full px-4 py-3 text-base sm:text-sm border border-border/40 rounded-xl bg-secondary/20 focus:bg-background focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-all duration-200 placeholder:text-muted-foreground/50 min-h-[44px]';

export default function CheckoutPage() {
  const { items, subtotal, couponDiscount, getDeliveryCharge, total, clearCart, itemCount, appliedCoupon } = useCart();
  const { data: allProducts = [] } = useProducts();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', phone: '', district: '', address: '' });
  const [honeypot, setHoneypot] = useState('');
  const [payment, setPayment] = useState<'cod' | 'bkash' | 'nagad'>('cod');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState('');
  const [fraudRecord, setFraudRecord] = useState<FraudRecord | null>(null);
  const [codBlocked, setCodBlocked] = useState(false);
  const [bkashMerchantMode, setBkashMerchantMode] = useState(false);
  const [bkashLoading, setBkashLoading] = useState(false);
  const trackedCheckout = useRef(false);
  const formStarted = useRef(false);

  // Redirect if cart is empty
  useEffect(() => {
    if (items.length === 0) navigate('/cart', { replace: true });
  }, [items.length, navigate]);

  useEffect(() => {
    getBkashPaymentType().then(type => setBkashMerchantMode(type === 'merchant')).catch(() => {});
    if (items.length > 0 && !trackedCheckout.current) {
      const ecomItems = items.map(i => toGA4Item({ id: i.product.id, name: i.product.name, price: i.product.price, category: i.product.category }, i.quantity));
      trackInitiateCheckout(subtotal, itemCount, ecomItems);
      // NOTE: trackBeginCheckoutClick fires from CartPage button click — NOT here to avoid duplicate
      trackedCheckout.current = true;
    }
  }, [items.length, subtotal, itemCount]);

  const delivery = form.district ? getDeliveryCharge(form.district) : 0;
  const orderTotal = total(form.district || 'ঢাকা');

  // Related products for upsell (same category, not in cart)
  const cartProductIds = new Set(items.map(i => i.product.id));
  const cartCategories = new Set(items.map(i => i.product.categorySlug));
  const upsellProducts = allProducts
    .filter(p => cartCategories.has(p.categorySlug) && !cartProductIds.has(p.id) && p.stock > 0)
    .slice(0, 3);

  const handleFormFocus = useCallback(() => {
    if (!formStarted.current) {
      trackFormStarted('checkout');
      formStarted.current = true;
    }
  }, []);

  const handleChange = (field: string, value: string) => {
    setForm(f => ({ ...f, [field]: value }));
    setErrors(e => ({ ...e, [field]: '' }));
    setApiError('');
    if (field === 'district' && value) {
      const ecomItems = items.map(i => toGA4Item({ id: i.product.id, name: i.product.name, price: i.product.price, category: i.product.category }, i.quantity));
      const shippingTier = value.includes('ঢাকা') ? 'inside_dhaka' : 'outside_dhaka';
      trackAddShippingInfo(ecomItems, subtotal, shippingTier);
    }
  };

  const handlePhoneChange = (value: string) => {
    handleChange('phone', value);
    const clean = value.replace(/[^0-9]/g, '');
    if (/^01[3-9]\d{8}$/.test(clean)) {
      const record = checkPhone(clean);
      setFraudRecord(record);
      const blocked = shouldBlockCOD(clean);
      setCodBlocked(blocked);
      if (blocked && payment === 'cod') setPayment('bkash');
      fetch('/api/fraud-check.php', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: clean }),
      }).then(res => res.ok ? res.json() : null).then(json => {
        if (json?.codBlocked) { setCodBlocked(true); if (payment === 'cod') setPayment('bkash'); }
      }).catch(() => {});
    } else {
      setFraudRecord(null);
      setCodBlocked(false);
    }
  };

  const { addToCart } = useCart();
  const handleUpsellAdd = (product: Product) => {
    addToCart(product);
    toast.success(`${product.name} যোগ হয়েছে`);
  };

  const handleSubmit = async () => {
    if (isHoneypotFilled(honeypot)) return;
    if (fraudRecord?.isBlacklisted) {
      setErrors({ phone: 'এই নম্বর থেকে অর্ডার গ্রহণ করা সম্ভব নয়' });
      trackCheckoutError('fraud_blocked', 'Blacklisted phone', orderTotal);
      return;
    }

    const sanitizedForm = {
      name: sanitizeHTML(form.name),
      phone: sanitizePhone(form.phone),
      district: sanitizeHTML(form.district),
      address: sanitizeHTML(form.address),
    };

    const result = schema.safeParse(sanitizedForm);
    if (!result.success) {
      const fieldErrors: Record<string, string> = {};
      result.error.issues.forEach(i => { fieldErrors[i.path[0] as string] = i.message; });
      setErrors(fieldErrors);
      trackCheckoutError('validation', result.error.issues.map(i => i.message).join(', '), orderTotal);
      return;
    }

    trackFormCompleted('checkout', orderTotal);

    if (payment === 'cod' && codBlocked) {
      setErrors({ phone: 'এই নম্বরে ক্যাশ অন ডেলিভারি বন্ধ আছে। অন্য পেমেন্ট পদ্ধতি ব্যবহার করুন।' });
      trackCheckoutError('fraud_blocked', 'COD blocked', orderTotal);
      return;
    }

    const ecomItems = items.map(i => toGA4Item({ id: i.product.id, name: i.product.name, price: i.product.price, category: i.product.category }, i.quantity));
    trackAddPaymentInfo(orderTotal, payment, ecomItems);

    // Client reference — server generates the final unique orderId
    const clientRef = 'IM' + Date.now().toString().slice(-8);
    const orderData = {
      orderId: clientRef,
      customerName: sanitizedForm.name,
      customerPhone: sanitizedForm.phone,
      district: sanitizedForm.district,
      address: sanitizedForm.address,
      items: items.map(i => ({
        productId: i.product.id,
        productName: i.product.name,
        quantity: i.quantity,
        price: i.product.price,
        variant: i.selectedVariant ? [i.selectedVariant.size, i.selectedVariant.color].filter(Boolean).join(' / ') : undefined,
      })),
      subtotal,
      delivery,
      discount: couponDiscount,
      total: orderTotal,
      payment,
      couponCode: appliedCoupon?.code,
      status: 'pending',
      createdAt: new Date().toISOString(),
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
        throw new Error('bKash URL পাওয়া যায়নি');
      } catch (err) {
        setApiError(getErrorMessage(err) || 'bKash পেমেন্ট শুরু করতে ব্যর্থ');
        trackCheckoutError('payment', getErrorMessage(err) || 'bKash failed', orderTotal);
        setBkashLoading(false);
      }
      return;
    }

    setLoading(true);
    setApiError('');
    try {
      const apiResult = await createOrderApi(orderData);
      // Use server-generated orderId and server-calculated values
      const confirmedOrderId = String(apiResult?.orderId || clientRef);
      const confirmedTotal = Number(apiResult?.total ?? orderTotal);
      const confirmedDelivery = Number(apiResult?.delivery ?? delivery);
      const confirmedDiscount = Number(apiResult?.discount ?? couponDiscount);

      // Record fraud tracking BEFORE navigation to prevent lost tracking
      recordOrder(form.phone, confirmedTotal);
      trackPurchase(
        confirmedOrderId, confirmedTotal,
        items.map(i => ({ id: i.product.id, quantity: i.quantity, name: i.product.name, price: i.product.price, category: i.product.category })),
        confirmedDelivery, appliedCoupon?.code,
        { name: form.name, phone: form.phone, district: form.district },
      );

      clearCart();
      navigate('/order-confirmed', {
        state: {
          orderId: confirmedOrderId,
          customerName: sanitizedForm.name,
          customerPhone: sanitizedForm.phone,
          district: sanitizedForm.district,
          address: sanitizedForm.address,
          items: items.map(i => ({
            productName: i.product.name,
            quantity: i.quantity,
            price: i.product.price,
            variant: i.selectedVariant ? [i.selectedVariant.size, i.selectedVariant.color].filter(Boolean).join(' / ') : undefined,
            image: i.product.images[0],
          })),
          subtotal,
          delivery: confirmedDelivery,
          discount: confirmedDiscount,
          total: confirmedTotal,
          payment,
        },
      });
    } catch (err) {
      setApiError(getErrorMessage(err) || 'অর্ডার তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
      trackCheckoutError('api', getErrorMessage(err) || 'Order creation failed', orderTotal);
    } finally {
      setLoading(false);
    }
  };

  const riskLevel = fraudRecord ? getRiskLevel(fraudRecord.riskScore) : null;

  const payments = [
    { id: 'cod' as const, label: '💵 ক্যাশ অন ডেলিভারি', desc: 'পণ্য হাতে পেয়ে পেমেন্ট', icon: null, disabled: codBlocked },
    { id: 'bkash' as const, label: 'bKash', desc: 'bKash পেমেন্ট', icon: bkashIcon, disabled: false },
    { id: 'nagad' as const, label: 'Nagad', desc: 'Nagad পেমেন্ট', icon: nagadIcon, disabled: false },
  ];

  if (items.length === 0) return null;

  return (
    <>
      <Helmet>
        <title>চেকআউট | I Mega Mart</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>

      <main className="container py-5 md:py-8 pb-36 md:pb-8">
        {/* Breadcrumb */}
        <nav className="flex items-center gap-1.5 text-xs text-muted-foreground/60 mb-6">
          <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-foreground hover:text-primary transition-colors font-medium">
            <ArrowLeft className="w-3.5 h-3.5" /> পেছনে যান
          </button>
          <span className="text-border/30">|</span>
          <Link to="/" className="hover:text-primary transition-colors">হোম</Link>
          <ChevronRight className="w-3 h-3" />
          <Link to="/cart" className="hover:text-primary transition-colors">কার্ট</Link>
          <ChevronRight className="w-3 h-3" />
          <span className="text-foreground font-medium">চেকআউট</span>
        </nav>

        <div className="grid lg:grid-cols-5 gap-6 lg:gap-10">
          {/* ═══ LEFT: Form ═══ */}
          <div className="lg:col-span-3 space-y-5">
            <h1 className="text-xl md:text-2xl font-heading font-bold tracking-tight">চেকআউট</h1>

            {/* API Error */}
            {apiError && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>{apiError}</AlertDescription>
              </Alert>
            )}

            {/* Fraud alerts */}
            {fraudRecord?.isBlacklisted && (
              <Alert variant="destructive">
                <ShieldAlert className="h-4 w-4" />
                <AlertDescription>এই ফোন নম্বর ব্লকলিস্টে আছে।</AlertDescription>
              </Alert>
            )}
            {!fraudRecord?.isBlacklisted && riskLevel === 'high' && (
              <Alert className="border-destructive/50 bg-destructive/5">
                <AlertTriangle className="h-4 w-4 text-destructive" />
                <AlertDescription className="text-destructive">এই নম্বরে ক্যাশ অন ডেলিভারি বন্ধ আছে।</AlertDescription>
              </Alert>
            )}

            {/* Honeypot */}
            <input type="text" name="website_url" value={honeypot} onChange={e => setHoneypot(e.target.value)}
              className="absolute -left-[9999px] opacity-0 h-0 w-0" tabIndex={-1} autoComplete="off" aria-hidden="true" />

            {/* Customer Info Card */}
            <div className="bg-card rounded-2xl border border-border/20 p-5 md:p-6 space-y-4 shadow-sm">
              <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center">1</span>
                তথ্য দিন
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="co-name" className="text-xs font-medium text-muted-foreground mb-1 block">আপনার নাম *</label>
                  <input id="co-name" value={form.name} onChange={e => handleChange('name', e.target.value)} onFocus={handleFormFocus}
                    className={inputClass} placeholder="নাম লিখুন" />
                  {errors.name && <p className="text-xs text-destructive mt-1">{errors.name}</p>}
                </div>
                <div>
                  <label htmlFor="co-phone" className="text-xs font-medium text-muted-foreground mb-1 block">ফোন নম্বর *</label>
                  <input id="co-phone" type="tel" value={form.phone} onChange={e => handlePhoneChange(e.target.value)} onFocus={handleFormFocus}
                    className={inputClass} placeholder="01XXXXXXXXX" />
                  {errors.phone && <p className="text-xs text-destructive mt-1">{errors.phone}</p>}
                </div>
              </div>

              <div>
                <label htmlFor="co-district" className="text-xs font-medium text-muted-foreground mb-1 block">জেলা *</label>
                <select id="co-district" value={form.district} onChange={e => handleChange('district', e.target.value)} onFocus={handleFormFocus}
                  className={inputClass}>
                  <option value="">জেলা নির্বাচন করুন</option>
                  {ALL_DISTRICTS.map(d => <option key={d} value={d}>{d}</option>)}
                </select>
                {errors.district && <p className="text-xs text-destructive mt-1">{errors.district}</p>}
              </div>

              <div>
                <label htmlFor="co-address" className="text-xs font-medium text-muted-foreground mb-1 block">সম্পূর্ণ ঠিকানা *</label>
                <textarea id="co-address" value={form.address} onChange={e => handleChange('address', e.target.value)} onFocus={handleFormFocus}
                  rows={2} className={`${inputClass} resize-none`} placeholder="বাসা, রোড, এলাকা" />
                {errors.address && <p className="text-xs text-destructive mt-1">{errors.address}</p>}
              </div>
            </div>

            {/* Payment Card */}
            <div className="bg-card rounded-2xl border border-border/20 p-5 md:p-6 space-y-4 shadow-sm">
              <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center">2</span>
                পেমেন্ট পদ্ধতি
              </h2>

              <div className="grid grid-cols-3 gap-2.5">
                {payments.map(p => (
                  <button key={p.id} disabled={p.disabled} onClick={() => setPayment(p.id)}
                    className={`flex flex-col items-center gap-2 p-3.5 rounded-xl border text-xs font-medium transition-all duration-200 ${
                      payment === p.id ? 'border-primary bg-primary/5 ring-2 ring-primary/15 shadow-sm' : 'border-border/40 hover:border-primary/30 hover:bg-secondary/20'
                    } ${p.disabled ? 'opacity-40 cursor-not-allowed' : ''}`}>
                    {p.icon ? <img src={p.icon} alt={p.label} className="w-8 h-8 object-contain" /> : <span className="text-xl">💵</span>}
                    <span className="text-[10px] leading-tight text-center">{p.label}</span>
                  </button>
                ))}
              </div>
              {codBlocked && <p className="text-xs text-destructive">এই নম্বরে ক্যাশ অন ডেলিভারি বন্ধ আছে</p>}
            </div>

            {/* Upsell */}
            {upsellProducts.length > 0 && (
              <div className="bg-card rounded-2xl border border-border/20 p-5 md:p-6 shadow-sm">
                <CheckoutUpsell products={upsellProducts} onAdd={handleUpsellAdd} currentTotal={orderTotal} />
              </div>
            )}

            {/* Trust signals */}
            <div className="flex flex-wrap items-center gap-4 text-[11px] text-muted-foreground/50 py-2">
              <span className="flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" /> নিরাপদ চেকআউট</span>
              <span className="flex items-center gap-1.5"><Truck className="w-3.5 h-3.5" /> দ্রুত ডেলিভারি</span>
              <span>💵 ক্যাশ অন ডেলিভারি</span>
            </div>
          </div>

          {/* ═══ RIGHT: Sticky Order Summary ═══ */}
          <div className="lg:col-span-2">
            <div className="lg:sticky lg:top-24">
              <div className="bg-card rounded-2xl border border-border/20 p-5 md:p-6 shadow-sm space-y-4">
                <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-primary" />
                  অর্ডার সামারি ({itemCount} পণ্য)
                </h2>

                {/* Items list */}
                <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
                  {items.map((item, idx) => (
                    <div key={`${item.product.id}-${idx}`} className="flex items-start gap-3">
                      <img src={item.product.images[0]} alt={item.product.name}
                        className="w-14 h-14 rounded-xl object-cover border border-border/20 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium line-clamp-2 leading-snug">{item.product.name}</p>
                        {item.selectedVariant?.size && <p className="text-[10px] text-muted-foreground/50">{item.selectedVariant.size}</p>}
                        <div className="flex items-center justify-between mt-1">
                          <span className="text-[10px] text-muted-foreground/50">× {item.quantity}</span>
                          <span className="text-xs font-bold">৳{(item.product.price * item.quantity).toLocaleString()}</span>
                        </div>
                        <StockCounter stock={item.product.stock} compact className="mt-1" />
                      </div>
                    </div>
                  ))}
                </div>

                {/* Totals */}
                <div className="border-t border-border/10 pt-3 space-y-2 text-sm">
                  <div className="flex justify-between"><span className="text-muted-foreground/60">সাবটোটাল</span><span>৳{subtotal.toLocaleString()}</span></div>
                  {couponDiscount > 0 && <div className="flex justify-between text-success"><span>ডিসকাউন্ট</span><span>-৳{couponDiscount.toLocaleString()}</span></div>}
                  <div className="flex justify-between"><span className="text-muted-foreground/60">ডেলিভারি</span><span>{!form.district ? '—' : delivery === 0 ? 'ফ্রি!' : `৳${delivery}`}</span></div>
                  <div className="flex justify-between font-heading font-bold text-lg border-t border-border/10 pt-2">
                    <span>মোট</span><span className="text-primary">৳{orderTotal.toLocaleString()}</span>
                  </div>
                </div>

                {/* Desktop CTA */}
                <Button className="w-full h-13 text-base font-semibold shadow-lg shadow-primary/20 transition-all duration-200 active:scale-[0.98] hidden lg:flex"
                  onClick={handleSubmit} disabled={loading || bkashLoading}>
                  {bkashLoading ? <><Loader2 className="w-4 h-4 animate-spin mr-2" /> bKash লোড হচ্ছে...</>
                    : loading ? <><Loader2 className="w-4 h-4 animate-spin mr-2" /> অর্ডার হচ্ছে...</>
                    : '✅ অর্ডার কনফার্ম করুন'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* ═══ Mobile Sticky Bottom CTA ═══ */}
      <div className="fixed bottom-16 md:bottom-0 left-0 right-0 bg-background/90 backdrop-blur-xl border-t border-border/15 p-3.5 z-50 lg:hidden safe-bottom"
        style={{ boxShadow: '0 -4px 16px rgba(0,0,0,0.06)' }}>
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium">মোট: <span className="text-primary font-bold text-base">৳{orderTotal.toLocaleString()}</span></span>
          <span className="text-[10px] text-muted-foreground/50">{itemCount} পণ্য</span>
        </div>
        <Button className="w-full h-12 text-base font-semibold shadow-lg shadow-primary/20 active:scale-[0.98]"
          onClick={handleSubmit} disabled={loading || bkashLoading}>
          {bkashLoading ? <><Loader2 className="w-4 h-4 animate-spin mr-2" /> bKash...</>
            : loading ? <><Loader2 className="w-4 h-4 animate-spin mr-2" /> অর্ডার হচ্ছে...</>
            : '✅ অর্ডার কনফার্ম করুন'}
        </Button>
      </div>
    </>
  );
}
