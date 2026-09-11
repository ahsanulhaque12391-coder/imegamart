import { Children, useRef, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '@/lib/i18n';

/** Horizontally scrolling product row with desktop scroll buttons; touch users swipe. */
export default function ProductRow({ children, label }: { children: ReactNode; label: string }) {
  const ref = useRef<HTMLUListElement>(null);
  const { t } = useI18n();
  const scroll = (dir: 1 | -1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' });
  };

  return (
    <div className="relative">
      <ul ref={ref} aria-label={label} className="-mx-4 flex snap-x gap-3 overflow-x-auto scroll-px-4 px-4 pb-2 scrollbar-hide md:mx-0 md:gap-4 md:scroll-px-0 md:px-0">
        {Children.map(children, (child) => (
          <li className="w-[164px] shrink-0 snap-start sm:w-[200px] lg:w-[232px]">{child}</li>
        ))}
      </ul>
      <button type="button" onClick={() => scroll(-1)} aria-label={t('common.previous')}
        className="absolute -left-4 top-[35%] hidden h-11 w-11 items-center justify-center rounded-lg border border-border bg-background shadow-raised hover:bg-secondary lg:inline-flex">
        <ChevronLeft className="h-5 w-5" aria-hidden="true" />
      </button>
      <button type="button" onClick={() => scroll(1)} aria-label={t('common.next')}
        className="absolute -right-4 top-[35%] hidden h-11 w-11 items-center justify-center rounded-lg border border-border bg-background shadow-raised hover:bg-secondary lg:inline-flex">
        <ChevronRight className="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
  );
}
