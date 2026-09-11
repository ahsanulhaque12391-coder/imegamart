import { Link } from 'react-router-dom';
import { useCategories } from '@/hooks/useCategories';
import { useI18n } from '@/lib/i18n';
import OptimizedImage from '@/components/ui/optimized-image';
import { Smartphone, Shirt, Home, Sparkles, Dumbbell, BookOpen, ShoppingBasket, Baby } from 'lucide-react';

const iconMap: Record<string, React.FC<{ className?: string }>> = { Smartphone, Shirt, Home, Sparkles, Dumbbell, BookOpen, ShoppingBasket, Baby };

const bgColors = ['bg-primary/6', 'bg-blue-500/6', 'bg-emerald-500/6', 'bg-pink-500/6', 'bg-orange-500/6', 'bg-violet-500/6', 'bg-teal-500/6', 'bg-amber-500/6'];
const iconColors = ['text-primary', 'text-blue-600', 'text-emerald-600', 'text-pink-600', 'text-orange-600', 'text-violet-600', 'text-teal-600', 'text-amber-600'];

export default function CategorySlider() {
  const { data: categories = [] } = useCategories();
  const { t } = useI18n();
  const active = categories.filter(c => c.isActive);

  if (active.length === 0) return null;

  return (
    <section className="py-10 md:py-16">
      <div className="container">
        <div className="mb-8 md:mb-12">
          <h2 className="!mb-0 text-xl md:text-3xl tracking-tight">{t('home.categories')}</h2>
          <div className="w-10 h-0.5 bg-primary/40 rounded-full mt-3" />
        </div>

        {/* Mobile: compact grid */}
        <div className="grid grid-cols-4 gap-5 md:hidden">
          {active.map((c, i) => {
            const Icon = iconMap[c.icon] || ShoppingBasket;
            return (
              <Link key={c.slug} to={`/shop?cat=${c.slug}`} className="flex flex-col items-center gap-3 group">
                <div className={`w-16 h-16 rounded-2xl ${bgColors[i % bgColors.length]} flex items-center justify-center group-hover:scale-105 transition-all duration-500 overflow-hidden`}>
                  {c.image ? (
                    <OptimizedImage src={c.image} alt={c.name} widths={[64, 128]} placeholder={false} className="w-full h-full rounded-2xl" />
                  ) : (
                    <Icon className={`w-6 h-6 ${iconColors[i % iconColors.length]} transition-colors`} />
                  )}
                </div>
                <span className="text-[11px] font-medium text-center leading-tight line-clamp-2 text-muted-foreground">{c.name}</span>
              </Link>
            );
          })}
        </div>

        {/* Desktop: card grid */}
        <div className="hidden md:grid md:grid-cols-4 lg:grid-cols-8 gap-6">
          {active.map((c, i) => {
            const Icon = iconMap[c.icon] || ShoppingBasket;
            return (
              <Link
                key={c.slug}
                to={`/shop?cat=${c.slug}`}
                className="group flex flex-col items-center gap-4 p-7 rounded-3xl bg-card hover:shadow-[0_12px_40px_-10px_hsl(0_0%_0%/0.08)] transition-all duration-500"
              >
                <div className={`w-14 h-14 rounded-2xl ${bgColors[i % bgColors.length]} flex items-center justify-center group-hover:scale-110 transition-transform duration-500 overflow-hidden`}>
                  {c.image ? (
                    <OptimizedImage src={c.image} alt={c.name} widths={[56, 112]} placeholder={false} className="w-full h-full rounded-2xl" />
                  ) : (
                    <Icon className={`w-7 h-7 ${iconColors[i % iconColors.length]} transition-colors`} />
                  )}
                </div>
                <div className="text-center">
                  <span className="text-sm font-medium group-hover:text-primary transition-colors duration-500">{c.name}</span>
                  <p className="text-[11px] text-muted-foreground/60 mt-1.5">{c.productCount} {t('home.products')}</p>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
