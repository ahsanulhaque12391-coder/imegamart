import { Children, forwardRef, useImperativeHandle, useRef, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useAutoAdvanceRow } from '@/hooks/useAutoAdvanceRow';

export interface ProductRowHandle { scroll: (dir: 1 | -1) => void }

/** Horizontally scrolling product row; touch users swipe, desktop uses the arrows in the section header.
 *  Gentle auto-advance: slides one product at a time, pauses on hover/touch (useAutoAdvanceRow). */
const ProductRow = forwardRef<ProductRowHandle, { children: ReactNode; label: string }>(function ProductRow({ children, label }, ref) {
  const listRef = useRef<HTMLUListElement>(null);
  const autoHandlers = useAutoAdvanceRow(listRef);
  useImperativeHandle(ref, () => ({
    scroll: (dir) => {
      const el = listRef.current;
      if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' });
    },
  }), []);

  return (
    <ul ref={listRef} aria-label={label} {...autoHandlers} className="-mx-4 flex snap-x gap-2.5 overflow-x-auto scroll-px-4 px-4 pb-2 scrollbar-hide md:mx-0 md:gap-4 md:scroll-px-0 md:px-0">
      {/* Mobile: exactly 2 cards per row (gap 10px), swipe for more. */}
      {Children.map(children, (child) => (
        <li className="w-[calc(50%-5px)] shrink-0 snap-start sm:w-[200px] lg:w-[232px]">{child}</li>
      ))}
    </ul>
  );
});

export default ProductRow;

/** 34px white circles with a hairline — placed in the section header, out of the card area (FIX-01 §3.6). */
export function RowArrows({ onPrev, onNext }: { onPrev: () => void; onNext: () => void }) {
  const { t } = useI18n();
  // 34px circle, 44px hit area (the ::before pad is invisible).
  const cls = "relative hidden h-[34px] w-[34px] items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors before:absolute before:-inset-[5px] before:content-[''] hover:bg-secondary md:inline-flex";
  return (
    <>
      <button type="button" onClick={onPrev} aria-label={t('common.previous')} className={cls}>
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </button>
      <button type="button" onClick={onNext} aria-label={t('common.next')} className={cls}>
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </>
  );
}
