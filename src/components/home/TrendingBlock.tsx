import type { Product } from '@/types';
import { CardsInSteps } from '@/components/common/Later';
import ProductCard from '@/components/product/ProductCard';
import SectionHeader from '@/components/common/SectionHeader';
import { useI18n } from '@/lib/i18n';

/** Top Selling (admin Trending tick) — same section grid as every other rail. */
export default function TrendingBlock({ products }: { products: Product[] }) {
  const { t } = useI18n();
  const items = products.filter((p) => p.isTrending).slice(0, 10);
  if (items.length === 0) return null;
  return (
    <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8" aria-labelledby="home-trending">
      <SectionHeader id="home-trending" title={t('home.trendingTitle')} action={{ href: '/shop', label: t('common.viewAll') }} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 lg:gap-5">
        <CardsInSteps>
          {items.map((p, i) => (
            <div key={p.id} className="h-full min-w-0">
              <ProductCard product={p} listId="top_selling" listName={t('home.trendingTitle')} index={i} priority={i < 2} />
            </div>
          ))}
        </CardsInSteps>
      </div>
    </section>
  );
}
