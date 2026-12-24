import { Eye } from 'lucide-react';
import { useProductPresence } from '@/hooks/useProductPresence';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';

/**
 * Real concurrent viewers, excluding this one. Hidden at 0 — there is no "1 person" floor and no
 * invented number. On its own, so that a new count does not draw the whole product page again.
 */
export default function LiveViewers({ productId }: { productId: string }) {
  const { others: viewersNow, today: viewedToday } = useProductPresence(productId);
  const { t } = useI18n();
  const fmt = useFormat();
  if (viewersNow <= 0 && viewedToday <= 1) return null;
  return (
    <p className="flex flex-wrap gap-1.5">
      {viewersNow > 0 && (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-sm font-medium text-[#166542]">
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          {t('product.viewingNow', { count: fmt.number(viewersNow) })}
        </span>
      )}
      {viewedToday > 1 && (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-1 text-sm font-medium text-foreground/80">
          {t('product.viewedToday', { count: fmt.number(viewedToday) })}
        </span>
      )}
    </p>
  );
}
