import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Smartphone, Shirt, Home, Sparkles, Dumbbell, BookOpen, ShoppingBasket, Baby } from 'lucide-react';
import { useCategories } from '@/hooks/useCategories';
import { useProducts } from '@/hooks/useProducts';
import { useSiteSettings } from '@/lib/siteSettings';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import OptimizedImage from '@/components/ui/optimized-image';
import SectionHeader from '@/components/common/SectionHeader';

const iconMap: Record<string, React.FC<{ className?: string }>> = { Smartphone, Shirt, Home, Sparkles, Dumbbell, BookOpen, ShoppingBasket, Baby };

/**
 * Category counts are computed from the same product list the shop uses, so
 * the numbers here always match /shop. Empty categories are not shown.
 */
export default function CategorySlider() {
  const { data: categories, isLoading: catLoading } = useCategories();
  const { data: products, isLoading: prodLoading } = useProducts();
  const { categoryImages } = useSiteSettings();
  const { t } = useI18n();
  const fmt = useFormat();

  const visible = useMemo(() => {
    if (!categories || !products) return [];
    const counts = new Map<string, number>();
    products.forEach((p) => counts.set(p.categorySlug, (counts.get(p.categorySlug) ?? 0) + 1));
    return categories
      .filter((c) => c.isActive && (counts.get(c.slug) ?? 0) > 0)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((c) => ({ ...c, count: counts.get(c.slug) ?? 0, image: c.image || categoryImages?.[c.slug] }));
  }, [categories, products, categoryImages]);

  if (catLoading || prodLoading) {
    // Same frame, paddings and grid as the loaded cards: the swap must not
    // change the section's height, or everything below it shifts (CLS).
    return (
      <section className="container section" aria-hidden="true">
        <div className="skeleton mb-5 h-7 w-48" />
        <ul className="-mx-4 flex gap-3 overflow-hidden px-4 pb-1 md:mx-0 md:grid md:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] md:px-0">
          {[0, 1, 2, 3, 4].map((i) => (
            <li key={i} className="w-[104px] shrink-0 md:w-auto">
              <div className="flex h-full flex-col items-center gap-2 rounded-xl border border-border bg-card px-2 py-3">
                <div className="skeleton h-14 w-14 rounded-lg" />
                <div className="skeleton h-4 w-16 rounded" />
                <div className="skeleton h-3 w-10 rounded" />
              </div>
            </li>
          ))}
        </ul>
      </section>
    );
  }
  if (visible.length === 0) return null;

  return (
    <section className="container section" aria-labelledby="home-categories">
      <SectionHeader id="home-categories" title={t('home.categories')} action={{ href: '/shop', label: t('common.viewAll') }} />
      <ul className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 scrollbar-hide md:mx-0 md:grid md:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] md:overflow-visible md:px-0">
        {visible.map((c) => {
          const Icon = iconMap[c.icon] || ShoppingBasket;
          return (
            <li key={c.slug} className="w-[104px] shrink-0 md:w-auto">
              <Link
                to={`/shop?cat=${encodeURIComponent(c.slug)}`}
                className="flex h-full flex-col items-center gap-2 rounded-xl border border-border bg-card px-2 py-3 text-center transition-colors hover:border-foreground/30"
              >
                {c.image ? (
                  <OptimizedImage src={c.image} alt="" widths={[112, 224]} sizes="56px" placeholder={false} className="h-14 w-14 rounded-lg" />
                ) : (
                  <span className="inline-flex h-14 w-14 items-center justify-center rounded-lg bg-secondary text-foreground/75">
                    <Icon className="h-6 w-6" aria-hidden="true" />
                  </span>
                )}
                <span className="line-clamp-2 text-sm font-medium leading-snug text-foreground">{c.name}</span>
                <span className="text-xs text-muted-foreground">{t('home.productCount', { count: fmt.number(c.count) })}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
