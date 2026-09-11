import { cn } from '@/lib/utils';
import { getDiscountPercent, useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

interface PriceProps {
  price: number;
  originalPrice?: number | null;
  size?: 'sm' | 'md' | 'lg';
  /** Show the "x% off" label next to the old price. */
  showDiscount?: boolean;
  className?: string;
}

const sizes = {
  sm: 'text-base',
  md: 'text-lg',
  lg: 'text-[1.75rem] leading-tight',
};

/** Current price first and prominent; old price and discount only when pricing supports it. */
export default function Price({ price, originalPrice, size = 'md', showDiscount = true, className }: PriceProps) {
  const fmt = useFormat();
  const { t } = useI18n();
  const pct = getDiscountPercent(price, originalPrice);

  return (
    <div className={cn('flex flex-wrap items-baseline gap-x-2 gap-y-0.5', className)}>
      <span className={cn('font-bold tabular-nums text-foreground', sizes[size])}>{fmt.price(price)}</span>
      {pct > 0 && originalPrice && (
        <>
          <span className="sr-only">{t('price.was')}</span>
          <s className={cn('tabular-nums text-muted-foreground', size === 'lg' ? 'text-base' : 'text-sm')}>{fmt.price(originalPrice)}</s>
          {showDiscount && (
            <span className={cn('font-semibold text-primary', size === 'lg' ? 'text-base' : 'text-sm')}>
              {t('price.off', { pct: fmt.number(pct) })}
            </span>
          )}
        </>
      )}
    </div>
  );
}
