import { forwardRef, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Star, BadgeCheck } from 'lucide-react';
import { useReviews } from '@/hooks/useSettings';
import { useProducts } from '@/hooks/useProducts';
import { useI18n } from '@/lib/i18n';
import SectionHeader from '@/components/common/SectionHeader';
import type { Review } from '@/types';
import { useAutoAdvanceRow } from '@/hooks/useAutoAdvanceRow';

/** Recent approved product reviews (from reviews.php) — never invented testimonials. */
const CustomerReviews = forwardRef<HTMLElement>(function CustomerReviews(_, ref) {
  const { data: reviews = [] } = useReviews();
  const { data: products = [] } = useProducts();
  const { t } = useI18n();
  const listRef = useRef<HTMLUListElement>(null);
  const autoHandlers = useAutoAdvanceRow(listRef, 4600);

  const top = useMemo(() => [...reviews]
    .filter((r) => r.comment.trim())
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, 9), [reviews]);

  if (top.length < 3) return null; // hidden until >=3 approved real reviews
  const productOf = (r: Review) => products.find((p) => p.id === r.productId);

  return (
    <section ref={ref} className="container section" aria-labelledby="home-reviews">
      <SectionHeader id="home-reviews" title={t('home.reviewsTitle')} description={t('home.reviewsSubtitle')} />
      <ul ref={listRef} {...autoHandlers} className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0">
        {top.map((r) => {
          const product = productOf(r);
          return (
            <li key={r.id} className="surface flex w-[85%] shrink-0 snap-start flex-col gap-3 p-5 sm:w-[60%] md:w-auto">
              <span className="flex gap-0.5" role="img" aria-label={t('review.star', { n: r.rating })}>
                {[1, 2, 3, 4, 5].map((i) => (
                  <Star key={i} className={`h-4 w-4 ${i <= r.rating ? 'fill-amber-400 text-amber-400' : 'fill-secondary text-border'}`} aria-hidden="true" />
                ))}
              </span>
              <p className="line-clamp-4 text-[15px] text-foreground">{r.comment}</p>
              <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border pt-3 text-sm">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 font-bold text-primary" aria-hidden="true">{r.customerName.trim().charAt(0).toUpperCase()}</span><span className="font-semibold text-foreground">{r.customerName}</span>
                {r.isVerified && (
                  <span className="inline-flex items-center gap-1 text-success"><BadgeCheck className="h-4 w-4" aria-hidden="true" />{t('home.verifiedBuyer')}</span>
                )}
                {product && (
                  <Link to={`/product/${product.slug}`} className="w-full truncate text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                    {product.name}
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
});

export default CustomerReviews;
