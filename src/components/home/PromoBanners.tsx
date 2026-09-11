import { Link } from 'react-router-dom';
import { usePromoBanners } from '@/hooks/useSettings';

export default function PromoBanners() {
  const { data: banners = [] } = usePromoBanners();
  const activeBanners = banners.filter((banner) => banner.isActive);

  if (activeBanners.length === 0) return null;

  return (
    <section className="container py-6 md:py-10">
      <div className={`grid gap-4 md:gap-6 ${activeBanners.length > 1 ? 'md:grid-cols-2' : 'md:grid-cols-1'}`}>
        {activeBanners.map((banner) => (
          <Link
            key={banner.id}
            to={banner.ctaLink || '/shop'}
            className="group relative overflow-hidden rounded-2xl aspect-[2.2/1] block"
          >
            <img
              src={banner.image}
              alt={banner.alt}
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              loading="lazy"
              width={1200}
              height={512}
            />
            <div className="absolute inset-0 bg-gradient-to-r from-foreground/60 to-transparent" />
            <div className="absolute inset-0 flex flex-col justify-center p-6 md:p-8">
              {banner.eyebrow && (
                <span className="text-[10px] md:text-xs font-bold text-primary-foreground/80 uppercase tracking-widest mb-1">
                  {banner.eyebrow}
                </span>
              )}
              <h3 className="text-xl md:text-3xl font-heading font-extrabold text-background mb-1.5 leading-tight">
                {banner.title}
              </h3>
              <p className="text-xs md:text-sm text-background/75 mb-3 max-w-[220px]">
                {banner.subtitle}
              </p>
              <span className="inline-flex items-center w-fit px-4 py-1.5 md:px-5 md:py-2 bg-background text-foreground text-xs md:text-sm font-semibold rounded-xl group-hover:bg-primary group-hover:text-primary-foreground transition-colors duration-300">
                {banner.ctaText} →
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
