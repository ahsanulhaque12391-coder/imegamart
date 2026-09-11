import { useState, useRef, useEffect } from 'react';
import { getErrorMessage } from '@/lib/errors';
import { useNavigate } from 'react-router-dom';
import { createOrder as createOrderApi, getDeliveryCharges } from '@/services/api';
import { isDhakaDistrict } from '@/lib/districts';
import { z } from 'zod';
import { trackPurchase, trackAddPaymentInfo, trackInitiateCheckout, trackAddShippingInfo, toGA4Item } from '@/lib/pixelEvents';
import { trackBeginCheckoutClick } from '@/lib/funnelTracking';
import { sanitizeHTML, sanitizePhone, isHoneypotFilled } from '@/lib/security';
import { checkPhone, shouldBlockCOD, getRiskLevel, recordOrder, type FraudRecord } from '@/lib/fraudChecker';
import { toast } from 'sonner';
import { getSiteSettings } from '@/lib/siteSettings';
import { createBkashPayment, storePendingOrder } from '@/services/bkashService';
import { getBkashPaymentType } from '@/services/paymentConfig';
import type { Product, DeliveryCharges } from '@/types';

const schema = z.object({
  name: z.string().trim().min(1, 'নাম দিন').max(100),
  phone: z.string().regex(/^01[3-9]\d{8}$/, 'সঠিক ফোন নম্বর দিন (01XXXXXXXXX)'),
  district: z.string().min(1, 'জেলা নির্বাচন করুন'),
  address: z.string().trim().min(1, 'ঠিকানা লিখুন').max(500),
});

type CheckoutStep = 'form' | 'payment';
type CheckoutForm = {
  name: string;
  phone: string;
  district: string;
  address: string;
};

const emptyForm: CheckoutForm = {
  name: '',
  phone: '',
  district: '',
  address: '',
};

const getPaymentConfig = () => getSiteSettings().payment;

export interface UseBuyNowCheckoutParams {
  open: boolean;
  onClose: () => void;
  product: Product;
  quantity: number;
  selectedVariant?: { size?: string; color?: string };
}

export function useBuyNowCheckout({
  open,
  onClose,
  product,
  quantity,
  selectedVariant,
}: UseBuyNowCheckoutParams) {
  const navigate = useNavigate();
  const [form, setForm] = useState<CheckoutForm>(emptyForm);
  const [honeypot, setHoneypot] = useState('');
  const [payment, setPayment] = useState<'cod' | 'bkash' | 'nagad'>('cod');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState('');
  const [fraudRecord, setFraudRecord] = useState<FraudRecord | null>(null);
  const [codBlocked, setCodBlocked] = useState(false);
  const [step, setStep] = useState<CheckoutStep>('form');
  const [paymentPhone, setPaymentPhone] = useState('');
  const [paymentTxnId, setPaymentTxnId] = useState('');
  const [paymentErrors, setPaymentErrors] = useState<Record<string, string>>({});
  const [deliveryCharges, setDeliveryCharges] = useState<DeliveryCharges>({ insideDhaka: 80, outsideDhaka: 150 });
  const [bkashLoading, setBkashLoading] = useState(false);
  const [bkashMerchantMode, setBkashMerchantMode] = useState(false);
  const trackedCheckout = useRef(false);

  const subtotal = product.price * quantity;
  const delivery = form.district
    ? (deliveryCharges.freeDeliveryMinAmount && subtotal >= deliveryCharges.freeDeliveryMinAmount
        ? 0
        : isDhakaDistrict(form.district)
          ? deliveryCharges.insideDhaka
          : deliveryCharges.outsideDhaka)
    : 0;
  const orderTotal = subtotal + delivery;
  const variantLabel = [
    selectedVariant?.size ? `সাইজ: ${selectedVariant.size}` : null,
    selectedVariant?.color ? `রং: ${selectedVariant.color}` : null,
  ].filter(Boolean).join(' • ');
  const previewImage = product.images[0] || '/placeholder.svg';

  useEffect(() => {
    if (open) {
      getDeliveryCharges().then(setDeliveryCharges).catch(() => {});
      getBkashPaymentType().then(type => setBkashMerchantMode(type === 'merchant')).catch(() => {});

      if (!trackedCheckout.current) {
        const ecomItems = [toGA4Item({ id: product.id, name: product.name, price: product.price, category: product.category }, quantity)];
        trackInitiateCheckout(product.price * quantity, quantity, ecomItems);
        trackBeginCheckoutClick('buy_now', product.price * quantity, quantity);
        trackedCheckout.current = true;
      }
    }

    if (!open) {
      trackedCheckout.current = false;
    }
  }, [open, product, quantity]);

  useEffect(() => {
    if (!open) return;

    const scrollY = window.scrollY;
    document.body.classList.add('modal-open');
    document.body.style.top = `-${scrollY}px`;

    return () => {
      document.body.classList.remove('modal-open');
      document.body.style.top = '';
      window.scrollTo(0, scrollY);
    };
  }, [open]);

  const resetState = () => {
    setStep('form');
    setForm(emptyForm);
    setHoneypot('');
    setPayment('cod');
    setErrors({});
    setApiError('');
    setFraudRecord(null);
    setCodBlocked(false);
    setPaymentPhone('');
    setPaymentTxnId('');
    setPaymentErrors({});
    setLoading(false);
    setBkashLoading(false);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const buildOrderData = (sanitizedForm: CheckoutForm, id: string) => ({
    orderId: id,
    customerName: sanitizedForm.name,
    customerPhone: sanitizedForm.phone,
    district: sanitizedForm.district,
    address: sanitizedForm.address,
    items: [{
      productId: product.id,
      productName: product.name,
      quantity,
      price: product.price,
      variant: variantLabel || undefined,
    }],
    subtotal,
    delivery,
    total: orderTotal,
    payment,
    paymentPhone: paymentPhone ? sanitizePhone(paymentPhone) : undefined,
    paymentTxnId: paymentTxnId ? sanitizeHTML(paymentTxnId) : undefined,
    status: 'pending',
    createdAt: new Date().toISOString(),
  });

  const handleChange = (field: keyof CheckoutForm, value: string) => {
    setForm(current => ({ ...current, [field]: value }));
    setErrors(current => ({ ...current, [field]: '' }));
    setApiError('');

    if (field === 'district' && value) {
      const ecomItems = [toGA4Item({ id: product.id, name: product.name, price: product.price, category: product.category }, quantity)];
      const shippingTier = value.includes('ঢাকা') ? 'inside_dhaka' : 'outside_dhaka';
      trackAddShippingInfo(ecomItems, subtotal, shippingTier);
    }
  };

  const handlePhoneChange = (value: string) => {
    handleChange('phone', value);
    const clean = value.replace(/[^0-9]/g, '');

    if (/^01[3-9]\d{8}$/.test(clean)) {
      const record = checkPhone(clean);
      const blocked = shouldBlockCOD(clean);
      setFraudRecord(record);
      setCodBlocked(blocked);

      if (blocked && payment === 'cod') {
        setPayment('bkash');
      }

      fetch('/api/fraud-check.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: clean }),
      })
        .then(res => (res.ok ? res.json() : null))
        .then(json => {
          if (json?.codBlocked) {
            setCodBlocked(true);
            if (payment === 'cod') {
              setPayment('bkash');
            }
          }
        })
        .catch(() => {});
    } else {
      setFraudRecord(null);
      setCodBlocked(false);
    }
  };

  const submitOrder = async () => {
    const sanitizedForm: CheckoutForm = {
      name: sanitizeHTML(form.name),
      phone: sanitizePhone(form.phone),
      district: sanitizeHTML(form.district),
      address: sanitizeHTML(form.address),
    };

    const id = 'IM' + Date.now().toString().slice(-8);
    const orderData = buildOrderData(sanitizedForm, id);

    setLoading(true);
    setApiError('');

    try {
      await createOrderApi(orderData);
      handleClose();
      navigate('/order-confirmed', {
        state: {
          orderId: id,
          customerName: sanitizedForm.name,
          customerPhone: sanitizedForm.phone,
          district: sanitizedForm.district,
          address: sanitizedForm.address,
          items: [{
            productName: product.name,
            quantity,
            price: product.price,
            variant: variantLabel || undefined,
            image: previewImage,
          }],
          subtotal,
          delivery,
          total: orderTotal,
          payment,
        },
      });
      recordOrder(sanitizedForm.phone, orderTotal);
      trackPurchase(
        id,
        orderTotal,
        [{ id: product.id, quantity, name: product.name, price: product.price, category: product.category }],
        delivery,
        undefined,
        { name: sanitizedForm.name, phone: sanitizedForm.phone, district: sanitizedForm.district },
      );
    } catch (err) {
      setApiError(getErrorMessage(err) || 'অর্ডার তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setLoading(false);
    }
  };

  const handleFormSubmit = async () => {
    if (isHoneypotFilled(honeypot)) return;
    if (fraudRecord?.isBlacklisted) {
      setErrors({ phone: 'এই নম্বর থেকে অর্ডার গ্রহণ করা সম্ভব নয়' });
      return;
    }

    const sanitizedForm: CheckoutForm = {
      name: sanitizeHTML(form.name),
      phone: sanitizePhone(form.phone),
      district: sanitizeHTML(form.district),
      address: sanitizeHTML(form.address),
    };

    const result = schema.safeParse(sanitizedForm);
    if (!result.success) {
      const fieldErrors: Record<string, string> = {};
      result.error.issues.forEach(issue => {
        fieldErrors[issue.path[0] as string] = issue.message;
      });
      setErrors(fieldErrors);
      return;
    }

    if (payment === 'cod' && codBlocked) {
      setErrors({ phone: 'এই নম্বরে ক্যাশ অন ডেলিভারি বন্ধ আছে।' });
      return;
    }

    if (payment === 'bkash' && bkashMerchantMode) {
      const id = 'IM' + Date.now().toString().slice(-8);
      const orderData = buildOrderData(sanitizedForm, id);
      setBkashLoading(true);
      setApiError('');

      try {
        const result = await createBkashPayment(orderTotal, id);
        if (result.data?.bkashURL) {
          storePendingOrder(orderData);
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

    if (payment === 'bkash' || payment === 'nagad') {
      const ecomItems = [toGA4Item({ id: product.id, name: product.name, price: product.price, category: product.category }, quantity)];
      trackAddPaymentInfo(orderTotal, payment, ecomItems);
      setStep('payment');
      return;
    }

    submitOrder();
  };

  const handlePaymentSubmit = () => {
    const nextErrors: Record<string, string> = {};

    if (!paymentPhone.match(/^01[3-9]\d{8}$/)) {
      nextErrors.paymentPhone = 'সঠিক নম্বর দিন';
    }
    if (!paymentTxnId.trim()) {
      nextErrors.paymentTxnId = 'ট্রানজেকশন আইডি দিন';
    }

    if (Object.keys(nextErrors).length) {
      setPaymentErrors(nextErrors);
      return;
    }

    setPaymentErrors({});
    submitOrder();
  };

  const riskLevel = fraudRecord ? getRiskLevel(fraudRecord.riskScore) : null;
  const paymentConfig = getPaymentConfig();
  const paymentLabel = payment === 'bkash' ? 'bKash' : 'Nagad';
  const paymentNumber = paymentConfig.paymentNumber;
  const sendAmount = payment === 'bkash'
    ? Math.ceil(orderTotal + (orderTotal * paymentConfig.bkashChargePercent) / 100)
    : Math.ceil(orderTotal + paymentConfig.nagadChargeFlat);

  const primaryLabel = step === 'payment'
    ? 'পেমেন্ট কনফার্ম করুন'
    : payment === 'cod'
      ? 'অর্ডার কনফার্ম করুন'
      : payment === 'bkash' && bkashMerchantMode
        ? 'bKash এ যান'
        : 'পরের ধাপে যান';

  const footerAmount = step === 'payment' ? sendAmount : orderTotal;
  const primaryDisabled = loading || bkashLoading;

  const copyNumber = (number: string) => {
    navigator.clipboard.writeText(number);
    toast.success('নম্বর কপি হয়েছে');
  };

  return {
    // form state
    form,
    honeypot,
    setHoneypot,
    payment,
    setPayment,
    errors,
    handleChange,
    handlePhoneChange,
    // flow state
    step,
    setStep,
    loading,
    bkashLoading,
    apiError,
    // fraud
    fraudRecord,
    riskLevel,
    codBlocked,
    // payment step state
    paymentPhone,
    setPaymentPhone,
    paymentTxnId,
    setPaymentTxnId,
    paymentErrors,
    setPaymentErrors,
    // derived
    subtotal,
    delivery,
    orderTotal,
    sendAmount,
    variantLabel,
    previewImage,
    paymentLabel,
    paymentNumber,
    footerAmount,
    primaryLabel,
    primaryDisabled,
    // actions
    handleClose,
    handleFormSubmit,
    handlePaymentSubmit,
    copyNumber,
  };
}
