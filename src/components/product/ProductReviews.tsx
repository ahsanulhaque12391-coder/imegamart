import RatingInline from '@/components/common/RatingInline';
import ReviewForm from '@/components/product/ReviewForm';
import { useProductReviews } from '@/hooks/useReviewSummary';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { Review } from '@/types';

/** The reviews of a product, and the form for a new one. */
export default function ProductReviews({ productId }: { productId: string }) {
  const { reviews, summary, isLoading: reviewsLoading, isError: reviewsError } = useProductReviews(productId);
  const { t } = useI18n();
  const fmt = useFormat();

  return (
    <section id="reviews" aria-labelledby="pdp-reviews" className="scroll-mt-24">
      <h2 id="pdp-reviews" className="mb-3 text-xl font-bold">{t('product.reviewsHeading', { count: fmt.number(summary.count) })}</h2>
      {summary.count > 0 && <RatingInline average={summary.average} count={summary.count} variant="full" className="mb-4" />}
      {reviews.length > 0 ? (
        <ul className="space-y-3">
          {reviews.map((r: Review) => (
            <li key={r.id} className="rounded-card border border-border p-4">
              <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold">{r.customerName}</span>
                <RatingInline average={r.rating} count={1} variant="full" className="[&>span:nth-child(n+2)]:hidden" />
                {r.isVerified && <span className="text-sm font-medium text-success">{t('home.verifiedBuyer')}</span>}
              </div>
              <p className="text-[15px] text-foreground/90">{r.comment}</p>
            </li>
          ))}
        </ul>
      ) : reviewsLoading ? (
        <div className="skeleton h-16 w-full" aria-hidden="true" />
      ) : reviewsError ? (
        <p role="status" className="rounded-card border border-dashed border-border p-4 text-[15px] text-muted-foreground">{t('product.reviewsError')}</p>
      ) : (
        <p className="rounded-card border border-dashed border-border p-4 text-[15px] text-muted-foreground">{t('product.noReviews')}</p>
      )}
      <ReviewForm productId={productId} />
    </section>
  );
}
