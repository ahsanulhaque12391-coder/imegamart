import { useState } from 'react';
import { Loader2, Tag, X } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/**
 * Discount code.
 *
 * Lives on the checkout page as well as the cart because Buy Now never passes
 * through the cart — without it, every Buy Now customer is structurally unable
 * to use a coupon the store is advertising.
 *
 * Applying is a nested-form hazard: checkout is already one big <form>, so this
 * is a plain <div> with a button, never a <form>, and Enter is handled here.
 */
export default function CouponField({ idPrefix, autoFocus }: { idPrefix: string; autoFocus?: boolean }) {
  const { appliedCoupon, applyCoupon, removeCoupon } = useCart();
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const inputId = `${idPrefix}-coupon`;
  const errorId = `${idPrefix}-coupon-error`;
  const typed = code.trim();

  const apply = async () => {
    if (!typed || busy) return;
    setBusy(true);
    setError('');
    const failure = await applyCoupon(typed);
    setBusy(false);
    if (failure) setError(failure);
    else setCode('');
  };

  if (appliedCoupon) {
    return (
      <p className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#E9EBEE] pl-2.5 text-sm font-semibold">
        <Tag className="h-4 w-4" aria-hidden="true" />{appliedCoupon.code}
        <button type="button" onClick={removeCoupon} aria-label={`${t('checkout.couponRemove')} ${appliedCoupon.code}`} className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground hover:text-foreground">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </p>
    );
  }

  return (
    <div>
      <div className="mfield">
        <input
          id={inputId} type="text" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder=" "
          autoFocus={autoFocus} value={code}
          onChange={(e) => { setCode(e.target.value); setError(''); }}
          // Enter must apply the coupon, not submit the order behind it.
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void apply(); } }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="mfield-control pr-24 uppercase"
        />
        <label htmlFor={inputId} className="mfield-label">{t('checkout.discountCode')}</label>
        <button type="button" onClick={() => void apply()} disabled={busy || !typed}
          className={cn('absolute inset-y-[5px] right-[5px] inline-flex min-w-16 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors',
            typed ? 'bg-[#121826] text-white hover:bg-primary' : 'bg-[#F1F2F4] text-muted-foreground')}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{t('checkout.couponApply')}
        </button>
      </div>
      {error && <p id={errorId} role="alert" className="field-error">{error}</p>}
    </div>
  );
}
