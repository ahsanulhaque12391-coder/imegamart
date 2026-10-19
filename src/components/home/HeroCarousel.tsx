import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { useHeroSlides, useHeroSideBanner } from '@/hooks/useSettings';
import OptimizedImage, { backdropSrc } from '@/components/ui/optimized-image';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { Button } from '@/components/ui/button';
import type { HeroSlide } from '@/types';

const AUTOPLAY_MS = 6000;
// Ghorer Bazar layout: a 5:2 slider and, beside it, a 5:4 box — at a 2:1 column
// split both come out the same height. Upload 1000×400 slides and a 500×400 box.
const frame = 'group relative aspect-[5/2] w-full overflow-hidden rounded-lg bg-secondary';
const sideFrame = 'relative aspect-[5/4] w-full overflow-hidden rounded-lg bg-secondary';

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
    const ctx = c.getContext('2d');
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
function Banner({ src, alt, sizes, priority }: { src: string; alt: string; sizes: string; priority?: boolean }) {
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
      <OptimizedImage src={src} alt={alt} widths={[640, 960, 1280, 1920]} sizes={sizes} priority={priority} placeholder={false} fit="contain" className="absolute inset-0" />
    </>
  );
}

function MaybeLink({ to, className, children }: { to?: string; className: string; children: React.ReactNode }) {
  if (!to) return <div className={className}>{children}</div>;
  return /^https?:\/\//.test(to)
    ? <a href={to} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>
    : <Link to={to} className={className}>{children}</Link>;
}

/** Shown when no slide is configured (or settings are unavailable) — no promotional claims. */
function FallbackHero() {
  const { t } = useI18n();
  return (
    <div className="rounded-xl border border-border bg-secondary/70 px-5 py-8 md:px-10 md:py-12">
      <p className="text-2xl font-bold text-foreground md:text-3xl">{t('home.heroFallbackTitle')}</p>
      <p className="mt-2 max-w-xl text-base text-muted-foreground md:text-lg">{t('home.heroFallbackText')}</p>
      <Button asChild className="mt-6 h-11"><Link to="/shop">{t('home.shopAll')}</Link></Button>
    </div>
  );
}

function useWide() {
  const query = '(min-width: 1024px)';
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches);
  useEffect(() => {
    const mql = window.matchMedia?.(query);
    if (!mql) return;
    const onChange = () => setWide(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return wide;
}

export default function HeroCarousel() {
  const { data: side } = useHeroSideBanner();
  const { data, isLoading } = useHeroSlides();
  const wide = useWide();
  const active = (data ?? []).filter((s: HeroSlide) => s.isActive && s.image);
  // The layout always has two parts: with no side banner saved, the last slide fills the box.
  // Only on wide screens, where the box is shown; phones keep every slide in the slider.
  const borrowed = wide && !side && active.length >= 2 ? active[active.length - 1] : null;
  // The alt doubles as the wrapping link's accessible name, so it must never
  // be empty (axe link-name) — slides are often saved without a title.
  const box = side
    ? { image: side.image, link: side.link, alt: side.alt || 'Offer banner' }
    : borrowed && { image: borrowed.image, link: borrowed.ctaLink, alt: borrowed.title || borrowed.ctaText || 'Offer banner' };
  const slides = borrowed ? active.slice(0, -1) : active;
  return (
    <section className="container pt-4 md:pt-6">
      <div className={box ? 'grid gap-3 lg:grid-cols-[2fr_1fr] lg:gap-5' : ''}>
        <HeroSlider slides={slides} isLoading={isLoading} />
        {box && (
          // Phones show only the big banner, as Ghorer Bazar does.
          <MaybeLink to={box.link} className={`${sideFrame} hidden lg:block`}>
            <Banner src={box.image} alt={box.alt} sizes="(min-width: 1024px) 33vw, 100vw" priority />
          </MaybeLink>
        )}
      </div>
    </section>
  );
}

function HeroSlider({ slides, isLoading }: { slides: HeroSlide[]; isLoading: boolean }) {
  const { t } = useI18n();
  const fmt = useFormat();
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
  const arrow = 'absolute top-1/2 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-background/90 text-foreground opacity-0 shadow transition-opacity hover:bg-background focus-visible:opacity-100 group-hover:opacity-100 md:inline-flex';

  return (
    <div
      className={`min-w-0 ${frame}`}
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
      <MaybeLink key={slide.id ?? current} to={slide.ctaLink} className="absolute inset-0 block animate-in fade-in duration-500">
        <span role="group" aria-roledescription="slide"
          aria-label={t('hero.slide', { n: fmt.number(current + 1), total: fmt.number(count) })}>
          {/* 60vw on phones caps the srcset pick at the 960 variant: a full-bleed
              banner needs no 1920px file on a 412px screen (~2.3x density). */}
          <Banner src={slide.image} alt={slide.title || slide.ctaText || 'Offer banner'} sizes="(min-width: 1024px) 66vw, 60vw" priority={current === 0} />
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
          <div className="absolute bottom-1 left-3 flex items-center">
            {slides.map((s, i) => (
              <button key={s.id ?? i} type="button" onClick={() => { setCurrent(i); setUserPaused(true); }}
                aria-label={t('hero.goTo', { n: fmt.number(i + 1) })} aria-current={i === current ? 'true' : undefined}
                className="inline-flex h-8 w-6 items-center justify-center">
                <span className={`block h-2 w-2 rounded-full shadow ${i === current ? 'bg-primary' : 'bg-white/80'}`} />
              </button>
            ))}
            {autoplay && (
              <button type="button" onClick={() => setUserPaused((p) => !p)} aria-label={userPaused ? t('hero.play') : t('hero.pause')}
                className="ml-1 inline-flex h-8 w-8 items-center justify-center rounded-full text-white/90 hover:bg-black/20">
                {userPaused ? <Play className="h-3.5 w-3.5" aria-hidden="true" /> : <Pause className="h-3.5 w-3.5" aria-hidden="true" />}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
