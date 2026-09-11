import { useState, useEffect, useRef } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { useNavigate } from 'react-router-dom';
import { createOrder as createOrderApi } from '@/services/api';
import { useCart } from '@/contexts/CartContext';
import { ALL_DISTRICTS } from '@/lib/districts';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { CheckCircle, X, AlertTriangle, ShieldAlert, Loader2 } from 'lucide-react';
import { z } from 'zod';
import { trackPurchase, trackInitiateCheckout, trackAddPaymentInfo, trackAddShippingInfo, toGA4Item } from '@/lib/pixelEvents';
import { sanitizeHTML, sanitizePhone, isHoneypotFilled } from '@/lib/security';
import { checkPhone, shouldBlockCOD, getRiskLevel, recordOrder, type FraudRecord } from '@/lib/fraudChecker';
import { toast } from 'sonner';
import { createBkashPayment, storePendingOrder } from '@/services/bkashService';
import { getBkashPaymentType } from '@/services/paymentConfig';
import bkashIcon from '@/assets/bkash.webp';
import nagadIcon from '@/assets/nagad.webp';

const schema = z.object({
  name: z.string().trim().min(1, 'নাম দিন').max(100),
  phone: z.string().regex(/^01[3-9]\d{8}$/, 'সঠিক ফোন নম্বর দিন (01XXXXXXXXX)'),
  district: z.string().min(1, 'জেলা নির্বাচন করুন'),
  address: z.string().trim().min(1, 'ঠিকানা লিখুন').max(500),
});

interface CheckoutModalProps {
  open: boolean;
  onClose: () => void;
}

export default function CheckoutModal({ open, onClose }: CheckoutModalProps) {
  const { items, subtotal, couponDiscount, getDeliveryCharge, total, clearCart, itemCount, appliedCoupon } = useCart();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', phone: '', district: '', address: '' });
  const [honeypot, setHoneypot] = useState('');
  const [payment, setPayment] = useState<'cod' | 'bkash' | 'nagad'>('cod');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [orderId, setOrderId] = useState('');
  const [apiError, setApiError] = useState('');
  const [fraudRecord, setFraudRecord] = useState<FraudRecord | null>(null);
  const [codBlocked, setCodBlocked] = useState(false);
  const [bkashMerchantMode, setBkashMerchantMode] = useState(false);
  const [bkashLoading, setBkashLoading] = useState(false);
  const trackedCheckout = useRef(false);

  useEffect(() => {
    if (open) {
      getBkashPaymentType().then(type => setBkashMerchantMode(type === 'merchant')).catch(() => {});
      if (items.length > 0 && !trackedCheckout.current) {
        const ecomItems = items.map(i => toGA4Item({ id: i.product.id, name: i.product.name, price: i.product.price, category: i.product.category }, i.quantity));
        trackInitiateCheckout(subtotal, itemCount, ecomItems);
        trackedCheckout.current = true;
      }
    }
    if (!open) trackedCheckout.current = false;
  }, [open, items.length, subtotal, itemCount]);

  // Lock body scroll when modal is open
  useEffect(() => {
    if (open) {
      const scrollY = window.scrollY;
      document.body.style.position = 'fixed';
      document.body.style.top = `-${scrollY}px`;
      document.body.style.left = '0';
      document.body.style.right = '0';
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.position = '';
        document.body.style.top = '';
        document.body.style.left = '';
        document.body.style.right = '';
        document.body.style.overflow = '';
        window.scrollTo(0, scrollY);
      };
    }
  }, [open]);

  if (!open) return null;

  const delivery = form.district ? getDeliveryCharge(form.district) : 0;
  const orderTotal = total(form.district || 'ঢাকা');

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

      // Background courier fraud check for COD blocking only
      fetch('/api/fraud-check.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: clean }),
      }).then(res => res.ok ? res.json() : null).then(json => {
        if (json?.codBlocked) {
          setCodBlocked(true);
          if (payment === 'cod') setPayment('bkash');
        }
      }).catch(() => {});
    } else {
      setFraudRecord(null);
      setCodBlocked(false);
    }
  };

  const handleSubmit = async () => {
    if (isHoneypotFilled(honeypot)) return;
    if (fraudRecord?.isBlacklisted) {
      setErrors({ phone: 'এই নম্বর থেকে অর্ডার গ্রহণ করা সম্ভব নয়' });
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
      return;
    }

    if (payment === 'cod' && codBlocked) {
      setErrors({ phone: 'এই নম্বরে ক্যাশ অন ডেলিভারি বন্ধ আছে। অন্য পেমেন্ট পদ্ধতি ব্যবহার করুন।' });
      return;
    }

    const ecomItems = items.map(i => toGA4Item({ id: i.product.id, name: i.product.name, price: i.product.price, category: i.product.category }, i.quantity));
    trackAddPaymentInfo(orderTotal, payment, ecomItems);

    const id = 'IM' + Date.now().toString().slice(-8);
    const orderData = {
      orderId: id,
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
        const result = await createBkashPayment(orderTotal, id);
        if (result.data?.bkashURL) {
          storePendingOrder({ ...orderData, couponCode: appliedCoupon?.code });
          window.location.href = result.data.bkashURL;
          return;
        }
        throw new Error('bKash URL পাওয়া যায়নি');
      } catch (err) {
        setApiError(getErrorMessage(err) || 'bKash পেমেন্ট শুরু করতে ব্যর্থ');
        setBkashLoading(false);
      }
      return;
    }

    setLoading(true);
    setApiError('');

    try {
      await createOrderApi(orderData);
      clearCart();
      onClose();
      navigate('/order-confirmed', {
        state: {
          orderId: id,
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
          delivery,
          discount: couponDiscount,
          total: orderTotal,
          payment,
        },
      });
      recordOrder(form.phone, orderTotal);
      trackPurchase(
        id, orderTotal,
        items.map(i => ({ id: i.product.id, quantity: i.quantity, name: i.product.name, price: i.product.price, category: i.product.category })),
        delivery, appliedCoupon?.code,
        { name: form.name, phone: form.phone, district: form.district },
      );
    } catch (err) {
      setApiError(getErrorMessage(err) || 'অর্ডার তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setLoading(false);
    }
  };

  const riskLevel = fraudRecord ? getRiskLevel(fraudRecord.riskScore) : null;

  const payments = [
    { id: 'cod' as const, label: '💵 ক্যাশ অন ডেলিভারি', desc: 'পণ্য হাতে পেয়ে পেমেন্ট করুন', icon: null, disabled: codBlocked },
    { id: 'bkash' as const, label: 'bKash', desc: 'bKash মোবাইল ব্যাংকিং', icon: bkashIcon, disabled: false },
    { id: 'nagad' as const, label: 'Nagad', desc: 'Nagad মোবাইল ব্যাংকিং', icon: nagadIcon, disabled: false },
  ];

  return (
    <div className="fixed inset-0 z-[9999]">
      <div className="absolute inset-0 bg-black/50" onClick={success ? () => { setSuccess(false); onClose(); } : onClose} />
      <div className="absolute inset-0 flex items-end md:items-center md:justify-center">
        <div className="relative z-[1] bg-background w-full h-full md:h-auto md:max-w-lg md:max-h-[calc(100dvh-2rem)] md:rounded-2xl flex flex-col md:border border-border/60 shadow-2xl">
        {/* Header */}
        <div className="shrink-0 bg-background border-b px-4 py-3 flex items-center justify-between z-10">
          <h2 className="font-heading font-bold">{success ? 'অর্ডার সফল!' : 'অর্ডার করুন'}</h2>
          <button onClick={() => { setSuccess(false); onClose(); }} aria-label="বন্ধ করুন"><X className="w-5 h-5" /></button>
        </div>

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto overscroll-contain" style={{ WebkitOverflowScrolling: 'touch' }}>
        {success ? (
          <div className="p-6 text-center">
            <div className="w-16 h-16 rounded-full bg-success/10 flex items-center justify-center mx-auto mb-4">
              <CheckCircle className="w-8 h-8 text-success" />
            </div>
            <h3 className="text-lg font-heading font-bold mb-1">অর্ডার সফল হয়েছে!</h3>
            <p className="text-sm text-muted-foreground mb-2">অর্ডার আইডি: <span className="font-mono font-bold text-foreground">{orderId}</span></p>
            <p className="text-sm text-muted-foreground mb-6">আমরা শীঘ্রই আপনার সাথে যোগাযোগ করবো</p>
          </div>
        ) : (
          <div className="p-4 space-y-4">
            {/* Summary */}
            <div className="bg-secondary/50 rounded-lg p-3">
              <p className="text-sm font-medium mb-1">{itemCount} টি পণ্য • সাবটোটাল: ৳{subtotal.toLocaleString()}</p>
            </div>

            {/* API Error */}
            {apiError && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>{apiError}</AlertDescription>
              </Alert>
            )}

            {/* Fraud Alert — only blocking messages */}
            {fraudRecord?.isBlacklisted && (
              <Alert variant="destructive">
                <ShieldAlert className="h-4 w-4" />
                <AlertDescription>এই ফোন নম্বর ব্লকলিস্টে আছে। অর্ডার গ্রহণ করা সম্ভব নয়।</AlertDescription>
              </Alert>
            )}
            {!fraudRecord?.isBlacklisted && riskLevel === 'high' && (
              <Alert className="border-destructive/50 bg-destructive/5">
                <AlertTriangle className="h-4 w-4 text-destructive" />
                <AlertDescription className="text-destructive">⚠️ এই নম্বরে ক্যাশ অন ডেলিভারি বন্ধ আছে। অনুগ্রহ করে bKash বা Nagad ব্যবহার করুন।</AlertDescription>
              </Alert>
            )}

            {/* Form */}
            <div className="space-y-2.5">
              <input type="text" name="website_url" value={honeypot} onChange={e => setHoneypot(e.target.value)}
                className="absolute -left-[9999px] opacity-0 h-0 w-0" tabIndex={-1} autoComplete="off" aria-hidden="true" />
              <div>
                <label htmlFor="checkout-name" className="sr-only">আপনার নাম</label>
                <input id="checkout-name" value={form.name} onChange={e => handleChange('name', e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-border/60 rounded-xl bg-secondary/30 focus:bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/50 transition-all duration-200 placeholder:text-muted-foreground/60" placeholder="আপনার নাম *" />
                {errors.name && <p className="text-xs text-destructive mt-0.5">{errors.name}</p>}
              </div>
              <div>
                <label htmlFor="checkout-phone" className="sr-only">ফোন নম্বর</label>
                <input id="checkout-phone" type="tel" value={form.phone} onChange={e => handlePhoneChange(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-border/60 rounded-xl bg-secondary/30 focus:bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/50 transition-all duration-200 placeholder:text-muted-foreground/60" placeholder="ফোন নম্বর * (01XXXXXXXXX)" />
                {errors.phone && <p className="text-xs text-destructive mt-0.5">{errors.phone}</p>}
              </div>
              <div>
                <label htmlFor="checkout-district" className="sr-only">জেলা</label>
                <select id="checkout-district" value={form.district} onChange={e => handleChange('district', e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-border/60 rounded-xl bg-secondary/30 focus:bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/50 transition-all duration-200">
                  <option value="">জেলা নির্বাচন করুন *</option>
                  {ALL_DISTRICTS.map(d => <option key={d} value={d}>{d}</option>)}
                </select>
                {errors.district && <p className="text-xs text-destructive mt-0.5">{errors.district}</p>}
              </div>
              <div>
                <label htmlFor="checkout-address" className="sr-only">ঠিকানা</label>
                <textarea id="checkout-address" value={form.address} onChange={e => handleChange('address', e.target.value)} rows={2}
                  className="w-full px-3.5 py-2.5 text-sm border border-border/60 rounded-xl bg-secondary/30 focus:bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/50 transition-all duration-200 resize-none placeholder:text-muted-foreground/60" placeholder="সম্পূর্ণ ঠিকানা * (বাসা, রোড, এলাকা)" />
                {errors.address && <p className="text-xs text-destructive mt-0.5">{errors.address}</p>}
              </div>
            </div>

            {/* Payment */}
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">পেমেন্ট পদ্ধতি</p>
              <div className="grid grid-cols-3 gap-2">
                {payments.map(p => (
                  <button key={p.id} disabled={p.disabled}
                    onClick={() => setPayment(p.id)}
                    className={`flex flex-col items-center gap-1.5 p-3 rounded-xl border text-xs font-medium transition-all duration-200 ${
                      payment === p.id ? 'border-primary bg-primary/5 ring-2 ring-primary/20 shadow-sm' : 'border-border/60 hover:border-primary/30 hover:bg-secondary/30'
                    } ${p.disabled ? 'opacity-40 cursor-not-allowed' : ''}`}>
                    {p.icon ? <img src={p.icon} alt={p.label} className="w-7 h-7 object-contain" /> : <span className="text-lg">💵</span>}
                    <span className="text-[10px] leading-tight text-center">{p.label}</span>
                  </button>
                ))}
              </div>
              {codBlocked && (
                <p className="text-xs text-destructive">ক্যাশ অন ডেলিভারি বন্ধ আছে এই নম্বরে</p>
              )}
            </div>

            {/* Order summary */}
            <div className="border-t pt-3 space-y-1 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">সাবটোটাল</span><span>৳{subtotal.toLocaleString()}</span></div>
              {couponDiscount > 0 && <div className="flex justify-between text-success"><span>ডিসকাউন্ট</span><span>-৳{couponDiscount.toLocaleString()}</span></div>}
              <div className="flex justify-between"><span className="text-muted-foreground">ডেলিভারি</span><span>{!form.district ? '—' : delivery === 0 ? 'ফ্রি!' : `৳${delivery}`}</span></div>
              <div className="flex justify-between font-heading font-bold text-base border-t pt-2"><span>মোট</span><span className="text-primary">৳{orderTotal.toLocaleString()}</span></div>
            </div>
          </div>
        )}
        </div>

        {/* Bottom CTA */}
        <div className="shrink-0 px-4 py-3 border-t border-border/40 bg-background safe-bottom" style={{ boxShadow: '0 -4px 16px rgba(0,0,0,0.06)' }}>
          <div className="flex items-center justify-center gap-3 mb-2 text-[10px] text-muted-foreground/50">
            <span>🔒 নিরাপদ চেকআউট</span>
            <span>•</span>
            <span>💵 ক্যাশ অন ডেলিভারি</span>
            <span>•</span>
            <span>🚚 দ্রুত ডেলিভারি</span>
          </div>
          {success ? (
            <Button variant="outline" className="w-full h-12 rounded-xl text-sm font-semibold transition-all duration-200" onClick={() => { setSuccess(false); onClose(); }}>শপিং চালিয়ে যান</Button>
          ) : (
            <Button className="w-full h-12 rounded-xl text-sm font-semibold shadow-lg shadow-primary/20 transition-all duration-200 active:scale-[0.98]" onClick={handleSubmit} disabled={loading || bkashLoading}>
              {bkashLoading ? <><Loader2 className="w-4 h-4 animate-spin mr-2" /> bKash লোড হচ্ছে...</> : loading ? <><Loader2 className="w-4 h-4 animate-spin mr-2" /> অর্ডার হচ্ছে...</> : '✅ অর্ডার কনফার্ম করুন'}
            </Button>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}
