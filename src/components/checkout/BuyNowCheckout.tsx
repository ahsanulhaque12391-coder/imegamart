import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, ArrowLeft, Copy, Loader2, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import OptimizedImage from '@/components/ui/optimized-image';
import { useModalA11y } from '@/hooks/useModalA11y';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import type { Product } from '@/types';
import { useBuyNowCheckout } from './useBuyNowCheckout';
import { DeliveryFields, PaymentMethodPicker, OrderTotals, FieldError, FIELD_ORDER, payableAmount } from './CheckoutFields';

interface BuyNowCheckoutProps {
  open: boolean;
  onClose: () => void;
  product: Product;
  quantity?: number;
  selectedVariant?: { size?: string; color?: string };
  /** @deprecated kept for compatibility — one responsive layout is used. */
  layout?: 'quick' | 'standard';
}

/** Quick checkout overlay: bottom sheet on phones, centred dialog from md. */
export default function BuyNowCheckout({ open, onClose, product, quantity = 1, selectedVariant }: BuyNowCheckoutProps) {
  const c = useBuyNowCheckout({ open, onClose, product, quantity, selectedVariant });
  const { t } = useI18n();
  const fmt = useFormat();
  const panelRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useModalA11y(open, panelRef, c.handleClose, { initialFocusRef: titleRef });

  // After a failed submit, move focus to the first field that needs attention.
  useEffect(() => {
    if (!c.submitAttempt) return;
    const first = FIELD_ORDER.find((f) => c.errors[f]);
    if (first) document.getElementById(`bn-${first}`)?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.submitAttempt]);

  if (!open) return null;

  const { amount, includesDelivery } = payableAmount({ subtotal: c.subtotal, delivery: c.delivery, district: c.form.district, deliveryKnown: c.deliveryKnown });
  const footerAmount = c.step === 'payment' ? c.sendAmount : amount;
  const footerLabel = c.step === 'payment' ? t('checkout.sendAmount') : includesDelivery ? t('checkout.total') : t('checkout.totalExclDelivery');

  return createPortal(
    <div className="fixed inset-0 z-[100]">
      <div className="absolute inset-0 bg-foreground/50 animate-in fade-in duration-200" onClick={c.handleClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="bn-title"
        className="absolute inset-x-0 bottom-0 flex max-h-[94dvh] flex-col rounded-t-xl bg-background shadow-overlay animate-in slide-in-from-bottom-6 duration-200 md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:max-h-[90dvh] md:w-full md:max-w-lg md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl md:slide-in-from-bottom-0"
      >
        <div className="flex items-start gap-2 border-b border-border px-4 py-3">
          {c.step === 'payment' && (
            <button type="button" onClick={() => c.setStep('form')} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-secondary" aria-label={t('checkout.editDetails')}>
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
          <div className="min-w-0 flex-1 py-1">
            <h2 id="bn-title" ref={titleRef} tabIndex={-1} className="text-lg font-bold outline-none">
              {c.step === 'payment' ? t('checkout.paymentStep', { label: c.paymentLabel }) : t('checkout.quickTitle')}
            </h2>
            <p className="text-sm text-muted-foreground">
              {c.step === 'payment' ? t('checkout.sendMoneyTitle', { label: c.paymentLabel }) : t('checkout.quickSubtitle')}
            </p>
          </div>
          <button type="button" onClick={c.handleClose} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-secondary" aria-label={t('common.close')}>
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div
          className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4"
          onFocusCapture={(e) => {
            const el = e.target as HTMLElement;
            if (el.matches('input, select, textarea')) window.setTimeout(() => el.scrollIntoView({ block: 'nearest' }), 250);
          }}
        >
          <div className="flex items-center gap-3 rounded-lg border border-border p-3">
            <OptimizedImage src={c.previewImage} alt="" widths={[128]} fit="contain" placeholder={false} className="h-14 w-14 shrink-0 rounded-md bg-white" />
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-[15px] font-medium leading-snug">{product.name}</p>
              {c.variantLabel && <p className="text-sm text-muted-foreground">{c.variantLabel}</p>}
              <p className="text-sm text-muted-foreground">{t('checkout.qty', { n: fmt.number(quantity) })}</p>
            </div>
            <span className="shrink-0 text-base font-bold tabular-nums">{fmt.price(c.subtotal)}</span>
          </div>

          {c.apiError && (
            <div role="alert" className="flex gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-[15px] text-destructive">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />{c.apiError}
            </div>
          )}
          {c.fraudRecord?.isBlacklisted && (
            <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-[15px] text-destructive">{t('checkout.blacklisted')}</div>
          )}

          {c.step === 'payment' ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-border p-4">
                <p className="text-sm text-muted-foreground">{t('checkout.sendMoneyNumber', { label: c.paymentLabel })}</p>
                <div className="mt-1 flex items-center justify-between gap-3">
                  <span className="text-2xl font-bold tracking-wide tabular-nums">{c.paymentNumber}</span>
                  <Button type="button" variant="outline" size="iconLg" onClick={() => void c.copyNumber(c.paymentNumber)} aria-label={t('checkout.copyNumber')}>
                    <Copy aria-hidden="true" />
                  </Button>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3 text-[15px]">
                  <div><dt className="text-sm text-muted-foreground">{t('checkout.orderAmount')}</dt><dd className="font-semibold tabular-nums">{fmt.price(c.orderTotal)}</dd></div>
                  <div><dt className="text-sm text-muted-foreground">{t('checkout.sendAmount')}</dt><dd className="font-bold tabular-nums text-primary">{fmt.price(c.sendAmount)}</dd></div>
                </dl>
              </div>
              <div>
                <label htmlFor="bn-payment-phone" className="field-label">{t('checkout.senderNumber')}</label>
                <input id="bn-payment-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="01XXXXXXXXX"
                  value={c.paymentPhone}
                  onChange={(e) => { c.setPaymentPhone(e.target.value); c.setPaymentErrors((cur) => ({ ...cur, paymentPhone: '' })); }}
                  aria-invalid={c.paymentErrors.paymentPhone ? true : undefined}
                  aria-describedby={c.paymentErrors.paymentPhone ? 'bn-payment-phone-error' : undefined}
                  className="field-control tabular-nums" />
                <FieldError id="bn-payment-phone-error" message={c.paymentErrors.paymentPhone} />
              </div>
              <div>
                <label htmlFor="bn-payment-txn" className="field-label">{t('checkout.txnId')}</label>
                <input id="bn-payment-txn" autoComplete="off" autoCapitalize="characters" spellCheck={false}
                  value={c.paymentTxnId}
                  onChange={(e) => { c.setPaymentTxnId(e.target.value); c.setPaymentErrors((cur) => ({ ...cur, paymentTxnId: '' })); }}
                  aria-invalid={c.paymentErrors.paymentTxnId ? true : undefined}
                  aria-describedby={c.paymentErrors.paymentTxnId ? 'bn-payment-txn-error' : 'bn-payment-txn-hint'}
                  className="field-control font-mono uppercase" />
                {!c.paymentErrors.paymentTxnId && <p id="bn-payment-txn-hint" className="field-hint">{t('checkout.txnHint')}</p>}
                <FieldError id="bn-payment-txn-error" message={c.paymentErrors.paymentTxnId} />
              </div>
            </div>
          ) : (
            <form
              noValidate
              onSubmit={(e) => { e.preventDefault(); void c.handleFormSubmit(); }}
              className="space-y-5"
              id="bn-form"
            >
              <input type="text" name="website_url" value={c.honeypot} onChange={(e) => c.setHoneypot(e.target.value)}
                className="absolute -left-[9999px] h-0 w-0 opacity-0" tabIndex={-1} autoComplete="off" aria-hidden="true" />
              <DeliveryFields idPrefix="bn" form={c.form} errors={c.errors} onChange={c.handleChange} />
              <div>
                <p className="field-label">{t('checkout.paymentMethod')}</p>
                <PaymentMethodPicker name="bn-payment" methods={c.methods} value={c.payment} onChange={c.setPayment} codBlocked={c.codBlocked} />
              </div>
              <OrderTotals subtotal={c.subtotal} delivery={c.delivery} district={c.form.district} deliveryKnown={c.deliveryKnown} className="rounded-lg bg-secondary/60 p-3" />
              <p className="text-sm text-muted-foreground">{t('checkout.serverConfirm')}</p>
            </form>
          )}
        </div>

        <div className="border-t border-border bg-background px-4 pt-3 pb-[max(env(safe-area-inset-bottom),12px)]">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <span className="text-sm text-muted-foreground">{footerLabel}</span>
            <span className="text-lg font-bold tabular-nums">{fmt.price(footerAmount)}</span>
          </div>
          <Button
            size="lg"
            className="w-full"
            type={c.step === 'payment' ? 'button' : 'submit'}
            form={c.step === 'payment' ? undefined : 'bn-form'}
            onClick={c.step === 'payment' ? c.handlePaymentSubmit : undefined}
            disabled={c.primaryDisabled}
            aria-busy={c.primaryDisabled || undefined}
          >
            {c.bkashLoading ? <><Loader2 className="animate-spin" aria-hidden="true" />{t('checkout.bkashProcessing')}</>
              : c.loading ? <><Loader2 className="animate-spin" aria-hidden="true" />{t('checkout.processing')}</>
              : c.primaryLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
