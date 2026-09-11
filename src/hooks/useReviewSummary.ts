import { useMemo } from 'react';
import { useReviews } from '@/hooks/useSettings';
import type { Review } from '@/types';

export interface RatingSummary {
  /** Mean of approved review ratings, one decimal. */
  average: number;
  count: number;
}

const cache = new WeakMap<Review[], Map<string, RatingSummary>>();

/** productId → summary, computed from approved reviews only. */
export function summarizeReviews(reviews: Review[]): Map<string, RatingSummary> {
  const hit = cache.get(reviews);
  if (hit) return hit;
  const totals = new Map<string, { sum: number; count: number }>();
  for (const r of reviews) {
    if (!r.productId) continue;
    const t = totals.get(r.productId) ?? { sum: 0, count: 0 };
    t.sum += r.rating;
    t.count += 1;
    totals.set(r.productId, t);
  }
  const out = new Map<string, RatingSummary>();
  totals.forEach((t, id) => out.set(id, { average: Math.round((t.sum / t.count) * 10) / 10, count: t.count }));
  cache.set(reviews, out);
  return out;
}

const EMPTY: Review[] = [];

/** Shared across all cards: one computation per reviews response. */
export function useReviewSummaries(): Map<string, RatingSummary> {
  const { data } = useReviews();
  return summarizeReviews(data ?? EMPTY);
}

/** Reviews + summary for one product, from the same list — header and review section always agree. */
export function useProductReviews(productId: string | undefined) {
  const query = useReviews();
  return useMemo(() => {
    const list = productId ? (query.data ?? []).filter((r) => r.productId === productId) : [];
    const total = list.reduce((s, r) => s + r.rating, 0);
    const summary = { average: list.length ? Math.round((total / list.length) * 10) / 10 : 0, count: list.length };
    return { reviews: list, summary, isLoading: query.isLoading, isError: query.isError };
  }, [productId, query.data, query.isLoading, query.isError]);
}
