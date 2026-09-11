import { createPortal } from 'react-dom';
import { ALL_DISTRICTS, isDhakaDistrict } from '@/lib/districts';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { X, ShieldAlert, AlertTriangle, ArrowLeft, Copy, Loader2 } from 'lucide-react';
import bkashIcon from '@/assets/bkash.webp';
import nagadIcon from '@/assets/nagad.webp';
import type { Product } from '@/types';
import { useBuyNowCheckout } from './useBuyNowCheckout';

interface BuyNowCheckoutProps {
  open: boolean;
  onClose: () => void;
  product: Product;
  quantity?: number;
  selectedVariant?: { size?: string; color?: string };
  layout?: 'quick' | 'standard';
}

const inputClassName = 'w-full rounded-xl border border-border/60 bg-secondary/30 px-3 py-2 text-[13px] transition-colors placeholder:text-muted-foreground/70 focus:border-primary/40 focus:bg-background focus:outline-none focus:ring-2 focus:ring-primary/20';
const panelClassName = 'rounded-2xl border border-border/60 bg-secondary/30 p-3';

export default function BuyNowCheckout({
  open,
  onClose,
  product,
  quantity = 1,
  selectedVariant,
  layout = 'standard',
}: BuyNowCheckoutProps) {
  const {
    form,
    honeypot,
    setHoneypot,
    payment,
    setPayment,
    errors,
    handleChange,
    handlePhoneChange,
    step,
    setStep,
    loading,
    bkashLoading,
    apiError,
    fraudRecord,
    riskLevel,
    codBlocked,
    paymentPhone,
    setPaymentPhone,
    paymentTxnId,
    setPaymentTxnId,
    paymentErrors,
    setPaymentErrors,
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
    handleClose,
    handleFormSubmit,
    handlePaymentSubmit,
    copyNumber,
  } = useBuyNowCheckout({ open, onClose, product, quantity, selectedVariant });

  const isQuickPopup = layout === 'quick';

  const payments = [
    { id: 'cod' as const, label: 'ক্যাশ', icon: null, disabled: codBlocked },
    { id: 'bkash' as const, label: 'bKash', icon: bkashIcon, disabled: false },
    { id: 'nagad' as const, label: 'Nagad', icon: nagadIcon, disabled: false },
  ];

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 isolate z-[9999]" role="dialog" aria-modal="true" aria-label="Buy now checkout">
      <div className="absolute inset-0 bg-foreground/45" onClick={handleClose} />

      <div
        className={`absolute inset-0 flex justify-center px-3 py-4 sm:p-6 ${
          isQuickPopup ? 'items-center' : 'items-end md:items-center'
        }`}
      >
        <div
          className={`pointer-events-auto relative z-[1] flex min-h-0 flex-col overflow-hidden border border-border/70 bg-background shadow-2xl ${
            isQuickPopup
              ? 'w-full max-w-[22rem] max-h-[70dvh] rounded-[26px]'
              : 'h-full w-full md:h-auto md:max-h-[calc(100dvh-2rem)] md:max-w-md md:rounded-2xl'
          }`}
        >
          <div className="shrink-0 border-b border-border/60 bg-background px-4 py-3">
            <div className="flex items-start gap-3">
              {step === 'payment' ? (
                <button
                  type="button"
                  onClick={() => setStep('form')}
                  className="mt-0.5 inline-flex h-9 w-9 items-center justify-center rounded-full border border-border/60 bg-secondary/40 text-foreground transition-colors hover:bg-secondary"
                  aria-label="পেছনে যান"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              ) : null}

              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted-foreground">Quick checkout</p>
                <h2 className="mt-1 font-heading text-base font-bold text-foreground">
                  {step === 'payment' ? `${paymentLabel} পেমেন্ট` : 'দ্রুত অর্ডার করুন'}
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  {step === 'payment'
                    ? 'সেন্ড মানি করে নম্বর ও TxnID দিন'
                    : 'নাম, ফোন, ঠিকানা আর পেমেন্ট দিলেই অর্ডার সম্পন্ন'}
                </p>
              </div>

              <button
                type="button"
                onClick={handleClose}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border/60 bg-secondary/40 text-foreground transition-colors hover:bg-secondary"
                aria-label="বন্ধ করুন"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4" style={{ WebkitOverflowScrolling: 'touch' }}>
            <div className="space-y-3.5">
              <div className={panelClassName}>
                <div className="flex items-start gap-3">
                   <img
                    src={previewImage}
                    alt={product.name}
                    className="h-12 w-12 shrink-0 rounded-xl border border-border/60 object-cover"
                    loading="lazy"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-1 text-[13px] font-semibold leading-snug text-foreground">{product.name}</p>
                    {variantLabel ? <p className="text-[11px] text-muted-foreground">{variantLabel}</p> : null}
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-muted-foreground">পরিমাণ: {quantity}</span>
                      <span className="font-heading text-sm font-bold text-primary">৳{subtotal.toLocaleString()}</span>
                    </div>
                  </div>
                </div>
              </div>

              {apiError ? (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription>{apiError}</AlertDescription>
                </Alert>
              ) : null}

              {fraudRecord?.isBlacklisted ? (
                <Alert variant="destructive">
                  <ShieldAlert className="h-4 w-4" />
                  <AlertDescription>এই ফোন নম্বর থেকে অর্ডার গ্রহণ করা সম্ভব নয়।</AlertDescription>
                </Alert>
              ) : null}

              {!fraudRecord?.isBlacklisted && riskLevel === 'high' ? (
                <Alert className="border-destructive/40 bg-destructive/5 text-destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription>এই নম্বরে ক্যাশ অন ডেলিভারি বন্ধ আছে, অনুগ্রহ করে bKash বা Nagad ব্যবহার করুন।</AlertDescription>
                </Alert>
              ) : null}

              {step === 'payment' ? (
                <>
                  <div className={panelClassName}>
                    <p className="text-sm font-semibold text-foreground">নিচের নম্বরে Send Money করুন</p>
                    <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-border/60 bg-background px-3 py-3">
                      <div>
                        <p className="text-[11px] text-muted-foreground">{paymentLabel} নম্বর</p>
                        <p className="font-mono text-base font-bold text-foreground">{paymentNumber}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyNumber(paymentNumber)}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-border/60 bg-secondary/40 text-foreground transition-colors hover:bg-secondary"
                        aria-label="নম্বর কপি করুন"
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-2xl border border-border/50 bg-background px-3 py-2.5">
                        <p className="text-muted-foreground">অর্ডার মূল্য</p>
                        <p className="mt-1 font-semibold text-foreground">৳{orderTotal.toLocaleString()}</p>
                      </div>
                      <div className="rounded-2xl border border-border/50 bg-background px-3 py-2.5">
                        <p className="text-muted-foreground">মোট পাঠাবেন</p>
                        <p className="mt-1 font-semibold text-primary">৳{sendAmount.toLocaleString()}</p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div>
                      <label htmlFor="payment-phone" className="mb-1 block text-xs font-medium text-muted-foreground">যে নম্বর থেকে পাঠিয়েছেন</label>
                      <input
                        id="payment-phone"
                        type="tel"
                        value={paymentPhone}
                        onChange={e => {
                          setPaymentPhone(e.target.value);
                          setPaymentErrors(current => ({ ...current, paymentPhone: '' }));
                        }}
                        className={inputClassName}
                        placeholder="01XXXXXXXXX"
                      />
                      {paymentErrors.paymentPhone ? <p className="mt-1 text-xs text-destructive">{paymentErrors.paymentPhone}</p> : null}
                    </div>

                    <div>
                      <label htmlFor="payment-txn" className="mb-1 block text-xs font-medium text-muted-foreground">ট্রানজেকশন আইডি (TxnID)</label>
                      <input
                        id="payment-txn"
                        value={paymentTxnId}
                        onChange={e => {
                          setPaymentTxnId(e.target.value);
                          setPaymentErrors(current => ({ ...current, paymentTxnId: '' }));
                        }}
                        className={inputClassName}
                        placeholder="যেমন: 8N7A2K4M5P"
                      />
                      {paymentErrors.paymentTxnId ? <p className="mt-1 text-xs text-destructive">{paymentErrors.paymentTxnId}</p> : null}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <input
                    type="text"
                    name="website_url"
                    value={honeypot}
                    onChange={e => setHoneypot(e.target.value)}
                    className="absolute -left-[9999px] h-0 w-0 opacity-0"
                    tabIndex={-1}
                    autoComplete="off"
                    aria-hidden="true"
                  />

                  <div className="space-y-2.5">
                    <div>
                      <label htmlFor="quick-checkout-name" className="mb-0.5 block text-[11px] font-medium text-muted-foreground">আপনার নাম</label>
                      <input
                        id="quick-checkout-name"
                        value={form.name}
                        onChange={e => handleChange('name', e.target.value)}
                        className={inputClassName}
                        placeholder="নাম লিখুন"
                      />
                      {errors.name ? <p className="mt-1 text-xs text-destructive">{errors.name}</p> : null}
                    </div>

                    <div>
                      <label htmlFor="quick-checkout-phone" className="mb-0.5 block text-[11px] font-medium text-muted-foreground">ফোন নম্বর</label>
                      <input
                        id="quick-checkout-phone"
                        type="tel"
                        value={form.phone}
                        onChange={e => handlePhoneChange(e.target.value)}
                        className={inputClassName}
                        placeholder="01XXXXXXXXX"
                      />
                      {errors.phone ? <p className="mt-1 text-xs text-destructive">{errors.phone}</p> : null}
                    </div>

                    <div>
                      <label htmlFor="quick-checkout-district" className="mb-0.5 block text-[11px] font-medium text-muted-foreground">জেলা</label>
                      <select
                        id="quick-checkout-district"
                        value={form.district}
                        onChange={e => handleChange('district', e.target.value)}
                        className={inputClassName}
                      >
                        <option value="">জেলা নির্বাচন করুন</option>
                        {ALL_DISTRICTS.map(district => (
                          <option key={district} value={district}>{district}</option>
                        ))}
                      </select>
                      {errors.district ? <p className="mt-1 text-xs text-destructive">{errors.district}</p> : null}
                    </div>

                    <div>
                      <label htmlFor="quick-checkout-address" className="mb-1 block text-xs font-medium text-muted-foreground">সম্পূর্ণ ঠিকানা</label>
                      <textarea
                        id="quick-checkout-address"
                        value={form.address}
                        onChange={e => handleChange('address', e.target.value)}
                        rows={3}
                        className={`${inputClassName} resize-none`}
                        placeholder="বাসা, রোড, এলাকা লিখুন"
                      />
                      {errors.address ? <p className="mt-1 text-xs text-destructive">{errors.address}</p> : null}
                    </div>
                  </div>

                  <div className={panelClassName}>
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium text-muted-foreground">পেমেন্ট পদ্ধতি</p>
                        {codBlocked ? <p className="mt-1 text-[11px] text-destructive">এই নম্বরে COD বন্ধ আছে</p> : null}
                      </div>
                      <span className="text-[11px] text-muted-foreground">সেফ চেকআউট</span>
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-2">
                      {payments.map(option => (
                        <button
                          key={option.id}
                          type="button"
                          disabled={option.disabled}
                          onClick={() => setPayment(option.id)}
                          className={`flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-center text-[11px] font-medium transition-colors ${
                            payment === option.id
                              ? 'border-primary/50 bg-primary/5 text-foreground ring-1 ring-primary/20'
                              : 'border-border/60 bg-background text-foreground hover:bg-secondary/40'
                          } ${option.disabled ? 'cursor-not-allowed opacity-40' : ''}`}
                        >
                          {option.icon ? (
                            <img src={option.icon} alt={option.label} className="h-7 w-7 object-contain" loading="lazy" />
                          ) : (
                            <span className="text-lg" aria-hidden="true">💵</span>
                          )}
                          <span>{option.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="shrink-0 border-t border-border/60 bg-card px-4 py-2.5 safe-bottom">
            <div className="mb-2 rounded-xl bg-secondary/40 px-3 py-2">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>মূল্য</span>
                <span>৳{subtotal.toLocaleString()}</span>
              </div>
              {step !== 'payment' && (
                <div className="mt-0.5 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>
                    ডেলিভারি {form.district ? (isDhakaDistrict(form.district) ? '(ঢাকা)' : '(ঢাকার বাইরে)') : ''}
                  </span>
                  <span>{form.district ? (delivery === 0 ? 'ফ্রি' : `৳${delivery.toLocaleString()}`) : '—'}</span>
                </div>
              )}
              <div className="mt-1 flex items-center justify-between border-t border-border/40 pt-1">
                <span className="text-xs font-semibold text-foreground">
                  {step === 'payment' ? 'সেন্ড মানি সহ' : 'সর্বমোট'}
                </span>
                <span className="font-heading text-base font-bold text-primary">৳{footerAmount.toLocaleString()}</span>
              </div>
            </div>

            <div className="flex items-center justify-center gap-2 mb-2 text-[9px] text-muted-foreground/50">
              <span>🔒 সেফ চেকআউট</span>
              <span>•</span>
              <span>✅ অরিজিনাল পণ্য</span>
              <span>•</span>
              <span>🚚 দ্রুত ডেলিভারি</span>
            </div>

            <Button
              className="h-10 w-full rounded-xl text-sm font-semibold shadow-sm"
              onClick={step === 'payment' ? handlePaymentSubmit : handleFormSubmit}
              disabled={primaryDisabled}
            >
              {bkashLoading ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> bKash লোড হচ্ছে...</>
              ) : loading ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> অর্ডার প্রসেস হচ্ছে...</>
              ) : (
                primaryLabel
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
