import { Star } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

interface RatingInlineProps {
  average: number;
  count: number;
  /** `compact`: one star + average + (count). `full`: five stars. */
  variant?: 'compact' | 'full';
  className?: string;
}

/** Renders nothing when there are no approved reviews — no placeholder stars, no zero ratings. */
export default function RatingInline({ average, count, variant = 'compact', className }: RatingInlineProps) {
  const fmt = useFormat();
  const { t } = useI18n();
  if (!count) return null;

  const label = t('rating.aria', { avg: fmt.number(average, 1), count: fmt.number(count) });
  const filled = Math.round(average);

  return (
    <div className={cn('flex items-center gap-1.5 text-sm', className)} role="img" aria-label={label}>
      {variant === 'full' ? (
        <span className="flex items-center gap-0.5" aria-hidden="true">
          {[1, 2, 3, 4, 5].map((i) => (
            <Star key={i} className={cn('h-4 w-4', i <= filled ? 'fill-warning text-warning' : 'fill-photo text-border')} />
          ))}
        </span>
      ) : (
        <Star className="h-4 w-4 shrink-0 fill-warning text-warning" aria-hidden="true" />
      )}
      <span aria-hidden="true" className="font-semibold text-foreground">{fmt.number(average, 1)}</span>
      <span aria-hidden="true" className="text-muted-foreground">({t('rating.count', { count: fmt.number(count) })})</span>
    </div>
  );
}
