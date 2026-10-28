import { Link } from 'react-router-dom';
import { usePromoBanners } from '@/hooks/useSettings';
import OptimizedImage from '@/components/ui/optimized-image';

/** Admin-configured banners only; nothing is shown when none are saved. */
export default function PromoBanners() {
  const { data: banners = [] } = usePromoBanners();
  const active = banners.filter((b) => b.isActive);
  if (active.length === 0) return null;

  return (
    <section className="container section">
      <div className={`grid gap-4 ${active.length > 1 ? 'md:grid-cols-2' : ''}`}>
        {active.map((banner) => (
          <Link
            key={banner.id}
            to={banner.ctaLink || '/shop'}
            className="group relative block aspect-[2.4/1] overflow-hidden rounded-card bg-photo"
          >
            <OptimizedImage src={banner.image} alt={banner.alt || banner.title} widths={[640, 960, 1280]} sizes="(max-width: 768px) 100vw, 50vw" className="absolute inset-0" />
            <div className="absolute inset-0 bg-foreground/55" aria-hidden="true" />
            <div className="absolute inset-0 flex max-w-[70%] flex-col justify-center p-5 text-background md:p-8">
              {banner.eyebrow && <span className="mb-1 text-[13px] font-medium text-background/85">{banner.eyebrow}</span>}
              <span className="font-heading text-xl font-bold leading-snug tracking-[-0.02em] md:text-2xl">{banner.title}</span>
              {banner.subtitle && <span className="mt-1 line-clamp-2 text-sm text-background/85">{banner.subtitle}</span>}
              {banner.ctaText && (
                <span className="mt-3 inline-flex h-11 w-fit items-center rounded-lg bg-card px-4 text-sm font-semibold text-foreground transition-colors group-hover:bg-secondary">
                  {banner.ctaText}
                </span>
              )}
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
