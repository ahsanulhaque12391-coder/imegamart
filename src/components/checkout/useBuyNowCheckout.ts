import { useState, useRef, useEffect } from 'react';
import { getErrorMessage } from '@/lib/errors';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { createOrder as createOrderApi } from '@/services/api';
import { isDhakaDistrict } from '@/lib/districts';
import { trackPurchase, trackAddPaymentInfo, trackInitiateCheckout, trackAddShippingInfo, toGA4Item } from '@/lib/pixelEvents';
import { trackBeginCheckoutClick } from '@/lib/funnelTracking';
import { sanitizeHTML, sanitizePhone, isHoneypotFilled } from '@/lib/security';
import { checkPhone, shouldBlockCOD, getRiskLevel, recordOrder, type FraudRecord } from '@/lib/fraudChecker';
import { getSiteSettings } from '@/lib/siteSettings';
import { createBkashPayment, storePendingOrder } from '@/services/bkashService';
import { getBkashPaymentType } from '@/services/paymentConfig';
import { useI18n } from '@/lib/i18n';
import { useDeliveryCharges, usePaymentGateways, availablePaymentMethods, type PaymentMethodId } from '@/hooks/useSettings';
import { loadCheckoutDraft, saveCheckoutDraft, clearCheckoutDraft, normalizeBdPhone, BD_MOBILE_RE, type CheckoutDraft } from '@/lib/checkoutDraft';
import { validateDelivery, friendlyOrderError, type FieldErrors } from './CheckoutFields';
import type { Product } from '@/types';

type CheckoutStep = 'form' | 'payment';

export interface UseBuyNowCheckoutParams {
  open: boolean;
  onClose: () => void;
  product: Product;
  quantity: number;
  selectedVariant?: { size?: string; color?: string };
}

export function useBuyNowCheckout({ open, onClose, product, quantity, selectedVariant }: UseBuyNowCheckoutParams) {
  const navigate = useNavigate();
  const { t } = useI18n();
  const [form, setForm] = useState<CheckoutDraft>(loadCheckoutDraft);
  const [honeypot, setHoneypot] = useState('');
  const { data: gateways } = usePaymentGateways();
  const methods = availablePaymentMethods(gateways);
  const [payment, setPayment] = useState<PaymentMethodId>('cod');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitAttempt, setSubmitAttempt] = useState(0);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState('');
  const [fraudRecord, setFraudRecord] = useState<FraudRecord | null>(null);
  const [codBlocked, setCodBlocked] = useState(false);
  const [step, setStep] = useState<CheckoutStep>('form');
  const [paymentPhone, setPaymentPhone] = useState('');
  const [paymentTxnId, setPaymentTxnId] = useState('');
  const [paymentErrors, setPaymentErrors] = useState<Record<string, string>>({});
  const { data: deliveryCharges } = useDeliveryCharges();
  const [bkashLoading, setBkashLoading] = useState(false);
  const [bkashMerchantMode, setBkashMerchantMode] = useState(false);
  const trackedCheckout = useRef(false);
  const submittingRef = useRef(false);

  // Server charges products.price (variant prices are not applied by orders.php).
  const subtotal = product.price * quantity;
  const deliveryKnown = Boolean(deliveryCharges);
  const delivery = form.district && deliveryCharges
    ? (deliveryCharges.freeDeliveryMinAmount && subtotal >= deliveryCharges.freeDeliveryMinAmount
        ? 0
        : isDhakaDistrict(form.district) ? deliveryCharges.insideDhaka : deliveryCharges.outsideDhaka)
    : null;
  const orderTotal = subtotal + (delivery ?? 0);
  const variantLabel = [
    selectedVariant?.size ? `${t('product.size')}: ${selectedVariant.size}` : null,
    selectedVariant?.color ? `${t('product.color')}: ${selectedVariant.color}` : null,
  ].filter(Boolean).join(' • ');
  const previewImage = product.images[0] || '';

  // Keep the chosen method valid for what the shop has enabled / what the number allows.
  const methodsKey = methods.join(',');
  useEffect(() => {
    const allowed = methods.filter((m) => !(m === 'cod' && codBlocked));
    if (allowed.length && !allowed.includes(payment)) setPayment(allowed[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [methodsKey, codBlocked, payment]);

  useEffect(() => { saveCheckoutDraft(form); }, [form]);

  useEffect(() => {
    if (open) {
      getBkashPaymentType().then((type) => setBkashMerchantMode(type === 'merchant')).catch(() => {});
      if (!trackedCheckout.current) {
        const ecomItems = [toGA4Item({ id: product.id, name: product.name, price: product.price, category: product.category }, quantity)];
        trackInitiateCheckout(product.price * quantity, quantity, ecomItems);
        trackBeginCheckoutClick('buy_now', product.price * quantity, quantity);
        trackedCheckout.current = true;
      }
    } else {
      trackedCheckout.current = false;
    }
  }, [open, product, quantity]);

  /** Closing keeps what the customer typed (saved as a draft); only transient state resets. */
  const handleClose = () => {
    if (loading || bkashLoading) return;
    setStep('form');
    setErrors({});
    setApiError('');
    setPaymentErrors({});
    setHoneypot('');
    onClose();
  };

  const sanitize = (): CheckoutDraft => ({
    name: sanitizeHTML(form.name.trim()),
    phone: sanitizePhone(normalizeBdPhone(form.phone)),
    district: sanitizeHTML(form.district),
    address: sanitizeHTML(form.address.trim()),
  });

  const buildOrderData = (f: CheckoutDraft, id: string) => ({
    orderId: id,
    customerName: f.name,
    customerPhone: f.phone,
    district: f.district,
    address: f.address,
    items: [{ productId: product.id, productName: product.name, quantity, price: product.price, variant: variantLabel || undefined }],
    subtotal,
    delivery: delivery ?? 0,
    total: orderTotal,
    payment,
    paymentPhone: paymentPhone ? sanitizePhone(normalizeBdPhone(paymentPhone)) : undefined,
    paymentTxnId: paymentTxnId ? sanitizeHTML(paymentTxnId.trim()) : undefined,
    status: 'pending',
    createdAt: new Date().toISOString(),
  });

  const handleChange = (field: keyof CheckoutDraft, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setApiError('');

    if (field === 'district' && value) {
      const ecomItems = [toGA4Item({ id: product.id, name: product.name, price: product.price, category: product.category }, quantity)];
      trackAddShippingInfo(ecomItems, subtotal, isDhakaDistrict(value) ? 'inside_dhaka' : 'outside_dhaka');
    }

    if (field === 'phone') {
      const clean = normalizeBdPhone(value);
      if (BD_MOBILE_RE.test(clean)) {
        setFraudRecord(checkPhone(clean));
        setCodBlocked(shouldBlockCOD(clean));
        fetch('/api/fraud-check.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: clean }),
        })
          .then((res) => (res.ok ? res.json() : null))
          .then((json) => { if (json?.codBlocked) setCodBlocked(true); })
          .catch(() => {});
      } else {
        setFraudRecord(null);
        setCodBlocked(false);
      }
    }
  };

  const submitOrder = async () => {
    if (submittingRef.current) return; // duplicate-submission guard (double taps, Enter + click)
    submittingRef.current = true;
    const f = sanitize();
    const clientRef = 'IM' + Date.now().toString().slice(-8);
    setLoading(true);
    setApiError('');

    try {
      const res = await createOrderApi(buildOrderData(f, clientRef));
      // orders.php recalculates price, delivery and discount — use its figures.
      const orderId = String(res?.orderId || clientRef);
      const total = Number(res?.total ?? orderTotal);
      const serverDelivery = Number(res?.delivery ?? delivery ?? 0);
      const discount = Number(res?.discount ?? 0);

      recordOrder(f.phone, total);
      trackPurchase(
        orderId, total,
        [{ id: product.id, quantity, name: product.name, price: product.price, category: product.category }],
        serverDelivery, undefined,
        { name: f.name, phone: f.phone, district: f.district },
      );
      clearCheckoutDraft();
      setForm(loadCheckoutDraft());
      setStep('form');
      onClose();
      navigate('/order-confirmed', {
        state: {
          orderId, customerName: f.name, customerPhone: f.phone, district: f.district, address: f.address,
          items: [{ productName: product.name, quantity, price: product.price, variant: variantLabel || undefined, image: previewImage }],
          subtotal: total - serverDelivery + discount, delivery: serverDelivery, discount, total, payment,
        },
      });
    } catch (err) {
      setApiError(friendlyOrderError(getErrorMessage(err), t));
    } finally {
      setLoading(false);
      submittingRef.current = false;
    }
  };

  const handleFormSubmit = async () => {
    if (isHoneypotFilled(honeypot) || loading || bkashLoading) return;
    if (fraudRecord?.isBlacklisted) {
      setErrors({ phone: t('checkout.blacklisted') });
      setSubmitAttempt((n) => n + 1);
      return;
    }

    const fieldErrors = validateDelivery(form, t);
    if (Object.keys(fieldErrors).length) {
      setErrors(fieldErrors);
      setSubmitAttempt((n) => n + 1);
      return;
    }

    if (payment === 'cod' && codBlocked) {
      setErrors({ phone: t('checkout.codBlocked') });
      setSubmitAttempt((n) => n + 1);
      return;
    }

    if (payment === 'bkash' && bkashMerchantMode) {
      const f = sanitize();
      const id = 'IM' + Date.now().toString().slice(-8);
      setBkashLoading(true);
      setApiError('');
      try {
        const result = await createBkashPayment(orderTotal, id);
        if (result.data?.bkashURL) {
          storePendingOrder(buildOrderData(f, id));
          window.location.href = result.data.bkashURL;
          return;
        }
        throw new Error('bKash URL missing');
      } catch (err) {
        setApiError(friendlyOrderError(getErrorMessage(err), t));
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

    void submitOrder();
  };

  const handlePaymentSubmit = () => {
    const nextErrors: Record<string, string> = {};
    if (!BD_MOBILE_RE.test(normalizeBdPhone(paymentPhone))) nextErrors.paymentPhone = t('error.correctNumber');
    if (!paymentTxnId.trim()) nextErrors.paymentTxnId = t('error.txnRequired');
    if (Object.keys(nextErrors).length) {
      setPaymentErrors(nextErrors);
      return;
    }
    setPaymentErrors({});
    void submitOrder();
  };

  const riskLevel = fraudRecord ? getRiskLevel(fraudRecord.riskScore) : null;
  const paymentConfig = getSiteSettings().payment;
  const paymentLabel = payment === 'bkash' ? 'bKash' : 'Nagad';
  const paymentNumber = paymentConfig.paymentNumber;
  const sendAmount = payment === 'bkash'
    ? Math.ceil(orderTotal + (orderTotal * paymentConfig.bkashChargePercent) / 100)
    : Math.ceil(orderTotal + paymentConfig.nagadChargeFlat);

  const primaryLabel = step === 'payment'
    ? t('checkout.submitPayment')
    : payment === 'cod'
      ? t('checkout.confirm')
      : payment === 'bkash' && bkashMerchantMode ? t('checkout.bkashPay') : t('checkout.continuePayment');

  const copyNumber = async (number: string) => {
    try {
      await navigator.clipboard.writeText(number);
      toast.success(t('checkout.numberCopied'));
    } catch { /* clipboard unavailable — the number stays visible */ }
  };

  return {
    form, honeypot, setHoneypot, payment, setPayment, methods, errors, submitAttempt, handleChange,
    step, setStep, loading, bkashLoading, apiError,
    fraudRecord, riskLevel, codBlocked,
    paymentPhone, setPaymentPhone, paymentTxnId, setPaymentTxnId, paymentErrors, setPaymentErrors,
    subtotal, delivery, deliveryKnown, orderTotal, sendAmount, variantLabel, previewImage,
    paymentLabel, paymentNumber, primaryLabel, primaryDisabled: loading || bkashLoading,
    handleClose, handleFormSubmit, handlePaymentSubmit, copyNumber,
  };
}
