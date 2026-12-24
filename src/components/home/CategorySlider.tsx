import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useCategories } from '@/hooks/useCategories';
import { useProducts } from '@/hooks/useProducts';
import { useSiteSettings } from '@/lib/siteSettings';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import OptimizedImage, { describedVariants } from '@/components/ui/optimized-image';
import { categoryTree, familySlugs } from '@/lib/categoryTree';
import { categoryPath } from '@/lib/storeLinks';
import SectionHeader from '@/components/common/SectionHeader';

// Round photo thumbnails, 72px on phones / 92px on desktop, label below (FIX-01 §3.5). Never a lucide icon in a grey box.
const listClass = 'grid grid-cols-4 gap-2.5 sm:gap-3.5 md:grid-cols-6 lg:grid-cols-8';
const thumbClass = 'relative flex h-12 w-12 items-center justify-center overflow-hidden sm:h-16 sm:w-16';

/**
 * Category counts are computed from the same product list the shop uses, so
 * the numbers here always match /shop. Empty categories are not shown. The
 * thumbnail is the category image, else the first in-stock product's photo.
 */
export default function CategorySlider() {
  const { data: categories, isLoading: catLoading } = useCategories();
  const { data: products, isLoading: prodLoading } = useProducts();
  const { categoryImages } = useSiteSettings();
  const { t } = useI18n();
  const fmt = useFormat();

  const visible = useMemo(() => {
    if (!categories || !products) return [];
    const firstPhoto = (slug: string) => {
      const slugs = familySlugs(categories, slug);
      const inCat = products.filter((p) => slugs.includes(p.categorySlug) && p.images[0]);
      return (inCat.find((p) => p.stock > 0) ?? inCat[0])?.images[0];
    };
    return categoryTree(categories, products).map((c) => {
      const own = c.image || categoryImages?.[c.slug];
      const { width, height } = describedVariants(own || '');
      // A logo or banner that is not square would lose its sides in the round frame: show it whole instead.
      return { ...c, image: own || firstPhoto(c.slug), whole: Boolean(width && height && Math.abs(width / height - 1) > 0.1) };
    });
  }, [categories, products, categoryImages]);

  if (catLoading || prodLoading) {
    // Same frame and sizes as the loaded items: the swap must not change the section's height (CLS).
    return (
      <section className="mx-auto max-w-7xl px-4 pb-6 pt-8 sm:px-6 sm:pb-8 sm:pt-10 lg:px-8" aria-hidden="true">
        <div className="skeleton mb-5 h-7 w-40" />
        <ul className={listClass}>
          {[0, 1, 2, 3, 4].map((i) => (
            <li key={i} className="flex min-w-0 flex-col items-center gap-2.5 rounded-xl border border-gray-100 bg-white p-2.5 sm:p-3.5">
              <div className={`skeleton ${thumbClass}`} />
              <div className="skeleton h-10 w-14" />
            </li>
          ))}
        </ul>
      </section>
    );
  }
  if (visible.length === 0) return null;

  return (
    <section className="mx-auto max-w-7xl px-4 pb-6 pt-8 sm:px-6 sm:pb-8 sm:pt-10 lg:px-8" aria-labelledby="home-categories">
      <SectionHeader id="home-categories" title={t('home.featuredCategories')} action={{ href: '/shop', label: t('common.viewAll') }} />
      <ul className={listClass}>
        {visible.map((c) => (
          <li key={c.slug} className="min-w-0">
            <Link
              to={categoryPath(c.slug)}
              className="group flex h-full min-w-0 flex-col items-center justify-between rounded-xl border border-gray-100/90 bg-white p-2.5 text-center shadow-[0_1px_4px_rgba(15,23,42,0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/35 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-3.5"
              aria-label={`${c.name}, ${t('home.productCount', { count: fmt.number(c.count) })}`}
            >
              <span className={thumbClass}>
                {c.image ? (
                  <OptimizedImage src={c.image} alt="" widths={[184, 368]} sizes="(max-width: 639px) 48px, 64px" fit={c.whole ? 'contain' : 'cover'} placeholder={false} className={`absolute ${c.whole ? 'inset-[10%]' : 'inset-0'} transition-transform duration-[400ms] ease-out group-hover:scale-[1.04]`} />
                ) : (
                  <span className="absolute inset-0 bg-photo" aria-hidden="true" />
                )}
              </span>
              <span className="mt-2.5 line-clamp-2 min-h-[2.5em] w-full text-[11px] font-semibold leading-snug tracking-[0.02em] text-gray-800 transition-colors group-hover:text-primary sm:text-xs">{c.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
