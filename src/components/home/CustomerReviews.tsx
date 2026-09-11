import { forwardRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Star, BadgeCheck } from 'lucide-react';
import { useReviews } from '@/hooks/useSettings';
import { useProducts } from '@/hooks/useProducts';
import { useI18n } from '@/lib/i18n';
import SectionHeader from '@/components/common/SectionHeader';
import type { Review } from '@/types';

/** Recent approved product reviews (from reviews.php) — never invented testimonials. */
const CustomerReviews = forwardRef<HTMLElement>(function CustomerReviews(_, ref) {
  const { data: reviews = [] } = useReviews();
  const { data: products = [] } = useProducts();
  const { t } = useI18n();

  const top = useMemo(() => [...reviews]
    .filter((r) => r.comment.trim())
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, 3), [reviews]);

  if (top.length === 0) return null;
  const productOf = (r: Review) => products.find((p) => p.id === r.productId);

  return (
    <section ref={ref} className="container section" aria-labelledby="home-reviews">
      <SectionHeader id="home-reviews" title={t('home.reviewsTitle')} description={t('home.reviewsSubtitle')} />
      <ul className="grid gap-4 md:grid-cols-3">
        {top.map((r) => {
          const product = productOf(r);
          return (
            <li key={r.id} className="surface flex flex-col gap-3 p-5">
              <span className="flex gap-0.5" role="img" aria-label={t('review.star', { n: r.rating })}>
                {[1, 2, 3, 4, 5].map((i) => (
                  <Star key={i} className={`h-4 w-4 ${i <= r.rating ? 'fill-accent text-accent' : 'fill-secondary text-border'}`} aria-hidden="true" />
                ))}
              </span>
              <p className="line-clamp-4 text-[15px] text-foreground">{r.comment}</p>
              <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border pt-3 text-sm">
                <span className="font-semibold text-foreground">{r.customerName}</span>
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
