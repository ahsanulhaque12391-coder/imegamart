import { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { Button } from '@/components/ui/button';

/**
 * Coupon entry.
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
          onClick={removeCoupon}
        >
          <X aria-hidden="true" />{t('checkout.couponRemove')}
        </Button>
      </div>
    );
  }

  return (
    <div>
      <div className="flex gap-2">
        <div className="mfield min-w-0 flex-1">
          <input
            id={inputId}
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            placeholder=" "
            value={code}
            onChange={(e) => { setCode(e.target.value); setError(''); }}
            // Enter must apply the coupon, not submit the order behind it.
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void apply(); } }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className="mfield-control uppercase"
          />
          <label htmlFor={inputId} className="mfield-label">{t('checkout.discountCode')}</label>
        </div>
        <Button type="button" variant="primaryOutline" className="h-14 shrink-0" onClick={() => void apply()} disabled={busy || !code.trim()}>
          {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
          {t('checkout.couponApply')}
        </Button>
      </div>
      {error && <p id={errorId} className="field-error mt-1.5">{error}</p>}
    </div>
  );
}
