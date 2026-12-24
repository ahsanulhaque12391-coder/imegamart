import { Link } from 'react-router-dom';
import { usePromoBanners } from '@/hooks/useSettings';
import OptimizedImage, { describedVariants } from '@/components/ui/optimized-image';
import { storeLink } from '@/lib/storeLinks';

/** Admin-configured banners only; nothing is shown when none are saved. */
export default function PromoBanners() {
  const { data: banners = [] } = usePromoBanners();
  const active = banners.filter((b) => b.isActive);
  if (active.length === 0) return null;

  return (
    <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-6">
        {active.map((banner) => {
          const hasText = Boolean(banner.eyebrow || banner.title || banner.subtitle || banner.ctaText);
          // No-text banner = artwork with baked-in text/logo: show the WHOLE
          // image at its natural aspect (from the upload descriptor when
          // present), full container width, never cropped or shaded.
          const { width: iw, height: ih } = describedVariants(banner.image || '');
          const naturalAspect = !hasText && iw && ih ? `${iw} / ${ih}` : undefined;
          return (
          <Link
            key={banner.id}
            to={storeLink(banner.ctaLink || '/shop')}
            style={naturalAspect ? { aspectRatio: naturalAspect } : undefined}
            className={`group relative block w-full overflow-hidden rounded-2xl shadow-sm transition-shadow hover:shadow-md ${hasText ? 'aspect-[2/1] md:aspect-[4.5/1] bg-photo' : `${naturalAspect ? '' : 'aspect-[3.85/1]'} bg-[#f6e7d8]`}`}
          >
            <OptimizedImage src={banner.image} alt={(banner.alt || banner.title || 'I Mega Mart banner').replace(/^\s*alt\s*=\s*["']?/i, '').replace(/["']\s*$/, '')} widths={[640, 960, 1280]} sizes="(max-width: 768px) 100vw, 1280px" fit={hasText ? 'cover' : 'contain'} className="absolute inset-0" />
            {hasText && <div className="absolute inset-0 bg-foreground/55" aria-hidden="true" />}
            {hasText && (
            <div className="absolute inset-0 flex max-w-[85%] md:max-w-[70%] flex-col justify-center p-5 text-background md:p-8">
              {banner.eyebrow && <span className="mb-1 text-[13px] font-medium text-background/85">{banner.eyebrow}</span>}
              <span className="font-heading text-xl font-bold leading-snug tracking-[-0.02em] md:text-2xl">{banner.title}</span>
              {banner.subtitle && <span className="mt-1 line-clamp-2 text-sm text-background/85">{banner.subtitle}</span>}
              {banner.ctaText && (
                <span className="mt-3 inline-flex h-11 w-fit items-center rounded-lg bg-card px-4 text-sm font-semibold text-foreground transition-colors group-hover:bg-secondary">
                  {banner.ctaText}
                </span>
              )}
            </div>
            )}
          </Link>
          );
        })}
      </div>
    </section>
  );
}
