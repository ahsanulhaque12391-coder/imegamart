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

// 4:5 photo tiles, radius 20; 7-up on desktop, snap-scroll on phones (reference-desktop.png).
const listClass = '-mx-4 flex snap-x gap-3 overflow-x-auto scroll-px-4 px-4 pb-1 scrollbar-hide md:mx-0 md:grid md:grid-cols-4 md:overflow-visible md:px-0 lg:grid-cols-5 xl:grid-cols-7';
const itemClass = 'w-[132px] shrink-0 snap-start md:w-auto';
const tileClass = 'relative block aspect-[4/5] overflow-hidden rounded-card bg-photo';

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
    // Same frame, paddings and grid as the loaded tiles: the swap must not
    // change the section's height, or everything below it shifts (CLS).
    return (
      <section className="container section" aria-hidden="true">
        <div className="skeleton mb-5 h-7 w-48" />
        <ul className={listClass}>
          {[0, 1, 2, 3, 4].map((i) => (
            <li key={i} className={itemClass}><div className={`skeleton ${tileClass}`} /></li>
          ))}
        </ul>
      </section>
    );
  }
  if (visible.length === 0) return null;

  return (
    <section className="container section" aria-labelledby="home-categories">
      <SectionHeader id="home-categories" title={t('home.categories')} action={{ href: '/shop', label: t('common.viewAll') }} />
      <ul className={listClass}>
        {visible.map((c) => {
          const Icon = iconMap[c.icon] || ShoppingBasket;
          return (
            <li key={c.slug} className={itemClass}>
              <Link
                to={`/shop?cat=${encodeURIComponent(c.slug)}`}
                className={`${tileClass} group transition-[box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2`}
                aria-label={`${c.name}, ${t('home.productCount', { count: fmt.number(c.count) })}`}
              >
                {c.image ? (
                  <OptimizedImage src={c.image} alt="" widths={[264, 528]} sizes="(max-width: 768px) 132px, 180px" placeholder={false} className="absolute inset-0 transition-transform duration-[400ms] ease-out group-hover:scale-[1.03]" />
                ) : (
                  <span className="absolute inset-0 flex items-center justify-center text-muted-foreground">
                    <Icon className="h-8 w-8" aria-hidden="true" />
                  </span>
                )}
                <span className="absolute inset-x-2.5 bottom-2.5 inline-flex min-h-9 items-center justify-center rounded-full bg-card/90 px-2 text-center text-[13px] font-medium leading-tight text-foreground backdrop-blur-[2px]">
                  <span className="line-clamp-2">{c.name}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
