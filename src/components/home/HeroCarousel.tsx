import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { useHeroSlides } from '@/hooks/useSettings';
import OptimizedImage, { backdropSrc } from '@/components/ui/optimized-image';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { useSiteSettings } from '@/lib/siteSettings';
import { Button } from '@/components/ui/button';
import type { HeroSlide } from '@/types';

const AUTOPLAY_MS = 6000;
// Image-only slides (text is part of the artwork) stay one 5:2 banner, framed with radius 20. Upload 1000×400 slides.
const frame = 'group relative aspect-[5/2] w-full overflow-hidden rounded-card bg-photo';
// Slides with admin-entered copy use the split layout: white copy panel + photo (reference-desktop.png).
const splitPhoto = 'group relative aspect-[5/4] w-full overflow-hidden rounded-card bg-photo md:aspect-auto md:min-h-[420px]';

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Average colour of each edge column of the image. The bands beside a
 * contained banner continue the banner's own background as SOLID colour —
 * the owner found the old blurred fill ugly, and a solid edge extension
 * reads as the banner simply being wider.
 */
function edgeFill(img: HTMLImageElement): string | null {
  try {
    const c = document.createElement('canvas');
    c.width = 10;
    c.height = 10;
    const ctx = c.getContext('2d', { willReadFrequently: true }); // getImageData follows; avoids the Canvas2D console warning
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, 10, 10);
    const col = (x: number) => {
      // Corners only: a banner's subject often reaches the edge's middle, but
      // its corners are almost always the flat background colour.
      const top = ctx.getImageData(x, 0, 1, 1).data;
      const bottom = ctx.getImageData(x, 9, 1, 1).data;
      const avg = (i: number) => Math.round((top[i] + bottom[i]) / 2);
      return `rgb(${avg(0)}, ${avg(1)}, ${avg(2)})`;
    };
    return `linear-gradient(to right, ${col(0)} 0%, ${col(0)} 50%, ${col(9)} 50%, ${col(9)} 100%)`;
  } catch {
    return null; // tainted canvas or blocked storage: the neutral frame stays
  }
}

/** Text is part of the artwork, so the slide is just the picture — whole, over a solid edge-colour fill for any leftover band. */
function Banner({ src, alt, sizes, priority, fit = 'contain' }: { src: string; alt: string; sizes: string; priority?: boolean; fit?: 'contain' | 'cover' }) {
  const [fill, setFill] = useState<string | null>(null);
  useEffect(() => {
    setFill(null);
    const probe = new Image();
    probe.src = backdropSrc(src); // smallest variant: tiny and usually cached
    probe.onload = () => setFill(edgeFill(probe));
    return () => { probe.onload = null; };
  }, [src]);
  return (
    <>
      <div aria-hidden="true" className="absolute inset-0" style={fill ? { background: fill } : undefined} />
      <OptimizedImage src={src} alt={alt} widths={[640, 960, 1280, 1920]} sizes={sizes} priority={priority} placeholder={false} fit={fit} className="absolute inset-0" />
    </>
  );
}

function MaybeLink({ to, className, children }: { to?: string; className: string; children: React.ReactNode }) {
  if (!to) return <div className={className}>{children}</div>;
  return /^https?:\/\//.test(to)
    ? <a href={to} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>
    : <Link to={to} className={className}>{children}</Link>;
}

/** Red slanted square before an eyebrow — the brand "point". */
function Point() {
  return <span aria-hidden="true" className="inline-block h-2.5 w-3 -skew-x-[22deg] rounded-[1px] bg-primary" />;
}

/** White copy panel: eyebrow, display headline, lead, primary + outline buttons. */
function CopyPanel({ eyebrow, title, lead, cta }: { eyebrow: string; title: string; lead?: string; cta?: { text: string; to: string } }) {
  const { t } = useI18n();
  const external = cta && /^https?:\/\//.test(cta.to);
  return (
    <div className="flex flex-col justify-center rounded-card border border-border bg-card px-5 py-7 md:px-10 md:py-12">
      <p className="flex items-center gap-2 text-[13px] font-medium text-brand-ink"><Point />{eyebrow}</p>
      <p className="mt-3 font-heading text-[2rem] font-extrabold leading-[1.1] text-foreground md:text-[3.25rem] lg:text-[3.5rem]">{title}</p>
      {lead && <p className="mt-4 max-w-xl text-[17px] leading-relaxed text-muted-foreground">{lead}</p>}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        {cta ? (
          <Button asChild size="lg" className="w-full sm:w-auto">
            {external ? <a href={cta.to} target="_blank" rel="noopener noreferrer">{cta.text}</a> : <Link to={cta.to}>{cta.text}</Link>}
          </Button>
        ) : (
          <Button asChild size="lg" className="w-full sm:w-auto"><Link to="/shop">{t('home.shopAll')}</Link></Button>
        )}
        <Button asChild variant="outline" size="lg" className="w-full sm:w-auto"><Link to="/shop">{t('nav.allCategories')}</Link></Button>
      </div>
    </div>
  );
}

/** Shown when no slide is configured (or settings are unavailable) — no promotional claims. */
function FallbackHero() {
  const { t } = useI18n();
  const settings = useSiteSettings();
  return <CopyPanel eyebrow={settings.siteName || 'I Mega Mart'} title={t('home.heroFallbackTitle')} lead={t('home.heroFallbackText')} />;
}

export default function HeroCarousel() {
  const { data, isLoading } = useHeroSlides();
  const active = (data ?? []).filter((s: HeroSlide) => s.isActive && s.image);
  return (
    <section className="container pt-4 md:pt-6">
      <HeroSlider slides={active} isLoading={isLoading} />
    </section>
  );
}

function HeroSlider({ slides, isLoading }: { slides: HeroSlide[]; isLoading: boolean }) {
  const { t } = useI18n();
  const fmt = useFormat();
  const settings = useSiteSettings();
  const [current, setCurrent] = useState(0);
  const [userPaused, setUserPaused] = useState(false);
  const [hoverPaused, setHoverPaused] = useState(false);
  const touchX = useRef<number | null>(null);
  const count = slides.length;
  const autoplay = count > 1 && !prefersReducedMotion();

  useEffect(() => { if (current >= count && count > 0) setCurrent(0); }, [current, count]);

  const go = useCallback((delta: number) => {
    if (count > 1) setCurrent((i) => (i + delta + count) % count);
  }, [count]);

  useEffect(() => {
    if (!autoplay || userPaused || hoverPaused) return;
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') go(1); }, AUTOPLAY_MS);
    return () => window.clearInterval(id);
  }, [autoplay, userPaused, hoverPaused, go]);

  if (isLoading) return <div className={`${frame} animate-pulse`} />;
  if (count === 0) return <FallbackHero />;

  const slide = slides[Math.min(current, count - 1)];
  // Admin-entered copy means the design is not in the artwork: use the split layout.
  const withCopy = Boolean(slide.title?.trim());
  const arrow = 'absolute top-1/2 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card text-foreground opacity-0 shadow-overlay transition-opacity hover:bg-secondary focus-visible:opacity-100 group-hover:opacity-100 md:inline-flex';

  const photo = (
    <div
      className={`min-w-0 ${withCopy ? splitPhoto : frame}`}
      aria-roledescription="carousel"
      aria-label={t('hero.label')}
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
      onFocusCapture={() => setHoverPaused(true)}
      onBlurCapture={() => setHoverPaused(false)}
      onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        if (touchX.current === null) return;
        const dx = e.changedTouches[0].clientX - touchX.current;
        if (Math.abs(dx) > 40) { go(dx < 0 ? 1 : -1); setUserPaused(true); }
        touchX.current = null;
      }}
    >
      <MaybeLink key={slide.id ?? current} to={slide.ctaLink} className="absolute inset-0 block animate-in fade-in duration-300">
        <span role="group" aria-roledescription="slide"
          aria-label={t('hero.slide', { n: fmt.number(current + 1), total: fmt.number(count) })}>
          {/* 60vw on phones caps the srcset pick at the 960 variant: a full-bleed
              banner needs no 1920px file on a 412px screen (~2.3x density). */}
          <Banner
            src={slide.image}
            alt={withCopy ? '' : (slide.title || slide.ctaText || 'Offer banner')}
            sizes={withCopy ? '(min-width: 1024px) 680px, 100vw' : '(min-width: 1024px) 1248px, 60vw'}
            priority={current === 0}
            fit={withCopy ? 'cover' : 'contain'}
          />
        </span>
      </MaybeLink>

      {count > 1 && (
        <>
          <button type="button" onClick={() => { go(-1); setUserPaused(true); }} aria-label={t('hero.prev')} className={`${arrow} left-3`}>
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => { go(1); setUserPaused(true); }} aria-label={t('hero.next')} className={`${arrow} right-3`}>
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
          <div className="absolute bottom-2 left-3 flex items-center rounded-full bg-card/90 px-1.5">
            {slides.map((s, i) => (
              <button key={s.id ?? i} type="button" onClick={() => { setCurrent(i); setUserPaused(true); }}
                aria-label={t('hero.goTo', { n: fmt.number(i + 1) })} aria-current={i === current ? 'true' : undefined}
                className="inline-flex h-8 w-6 items-center justify-center">
                <span className={`block h-1.5 rounded-full transition-[width] ${i === current ? 'w-5 bg-primary' : 'w-1.5 bg-border'}`} />
              </button>
            ))}
            {autoplay && (
              <button type="button" onClick={() => setUserPaused((p) => !p)} aria-label={userPaused ? t('hero.play') : t('hero.pause')}
                className="ml-1 inline-flex h-8 w-8 items-center justify-center rounded-full text-foreground hover:bg-secondary">
                {userPaused ? <Play className="h-3.5 w-3.5" aria-hidden="true" /> : <Pause className="h-3.5 w-3.5" aria-hidden="true" />}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );

  if (!withCopy) return photo;

  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] md:gap-5">
      <CopyPanel
        eyebrow={settings.siteName || 'I Mega Mart'}
        title={slide.title!.trim()}
        lead={slide.subtitle?.trim() || undefined}
        cta={slide.ctaText?.trim() ? { text: slide.ctaText.trim(), to: slide.ctaLink?.trim() || '/shop' } : undefined}
      />
      {photo}
    </div>
  );
}
