import { useState } from 'react';
import { Tag, Loader2, X } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { Button } from '@/components/ui/button';

/**
 * Coupon entry, collapsed until asked for.
 *
 * Lives on the checkout page as well as the cart because Buy Now never passes
 * through the cart — without it, every Buy Now customer is structurally unable
 * to use a coupon the store is advertising.
 *
 * Applying is a nested-form hazard: checkout is already one big <form>, so this
 * is a plain <div> with a button, never a <form>, and Enter is handled here.
 */
export default function CouponField({ idPrefix }: { idPrefix: string }) {
  const { appliedCoupon, couponDiscount, applyCoupon, removeCoupon } = useCart();
  const { t } = useI18n();
  const fmt = useFormat();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const inputId = `${idPrefix}-coupon`;
  const errorId = `${idPrefix}-coupon-error`;

  const apply = async () => {
    const trimmed = code.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError('');
    const failure = await applyCoupon(trimmed);
    setBusy(false);
    if (failure) setError(failure);
    else setCode('');
  };

  if (appliedCoupon) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-card border border-success/40 bg-success/5 p-3.5">
        <p className="min-w-0 text-[15px]">
          <span className="font-semibold text-success">{appliedCoupon.code}</span>
          {couponDiscount > 0 && (
            <span className="block text-sm text-muted-foreground tabular-nums">
              −{fmt.price(couponDiscount)}
            </span>
          )}
        </p>
        <Button
          type="button" variant="ghost" size="sm"
          onClick={() => { removeCoupon(); setOpen(true); }}
        >
          <X aria-hidden="true" />{t('checkout.couponRemove')}
        </Button>
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center justify-center gap-2 rounded-card border border-dashed border-border p-3.5 text-[15px] font-medium text-foreground transition-colors hover:bg-accent/30"
      >
        <Tag className="h-4 w-4" aria-hidden="true" />
        {t('checkout.couponPrompt')}
      </button>
    );
  }

  return (
    <div className="rounded-card border border-border p-3.5">
      <label htmlFor={inputId} className="field-label">{t('checkout.couponPrompt')}</label>
      <div className="mt-1.5 flex gap-2">
        <input
          id={inputId}
          type="text"
          autoComplete="off"
          autoCapitalize="characters"
          placeholder={t('checkout.couponPlaceholder')}
          value={code}
          onChange={(e) => { setCode(e.target.value); setError(''); }}
          // Enter must apply the coupon, not submit the order behind it.
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void apply(); } }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="field-control flex-1 uppercase"
        />
        <Button type="button" variant="primaryOutline" onClick={() => void apply()} disabled={busy || !code.trim()}>
          {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
          {t('checkout.couponApply')}
        </Button>
      </div>
      {error && <p id={errorId} className="field-error mt-1.5">{error}</p>}
    </div>
  );
}
