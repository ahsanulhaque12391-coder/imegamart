import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { useHeroSlides, useHeroSideBanner } from '@/hooks/useSettings';
import OptimizedImage from '@/components/ui/optimized-image';
import { useSiteSettings } from '@/lib/siteSettings';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { Button } from '@/components/ui/button';
import type { HeroSlide, HeroSideBanner } from '@/types';

const AUTOPLAY_MS = 6000;
const frame = 'relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-secondary sm:aspect-[2/1] lg:aspect-[3/1] lg:max-h-[420px]';
// Beside the square side banner the slider takes the row's height instead of its own ratio.
const framed = (withSide: boolean) => withSide ? `${frame} lg:aspect-auto lg:h-[380px] lg:max-h-none` : frame;

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function Cta({ slide }: { slide: HeroSlide }) {
  if (!slide.ctaText || !slide.ctaLink) return null;
  const external = /^https?:\/\//.test(slide.ctaLink);
  return (
    <Button asChild className="mt-4 h-11 w-fit self-start md:mt-6">
      {external
        ? <a href={slide.ctaLink} target="_blank" rel="noopener noreferrer">{slide.ctaText}</a>
        : <Link to={slide.ctaLink}>{slide.ctaText}</Link>}
    </Button>
  );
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

/** The square promo box (1:1) beside the slider; full width under it on small screens. */
function SideBanner({ banner }: { banner: HeroSideBanner }) {
  const image = (
    <OptimizedImage
      src={banner.image}
      alt={banner.alt || ''}
      widths={[480, 760]}
      sizes="(min-width: 1024px) 380px, 100vw"
      priority
      placeholder={false}
      fit="contain"
      className="absolute inset-0"
    />
  );
  const box = 'relative block aspect-square w-full overflow-hidden rounded-xl bg-secondary lg:h-[380px] lg:w-[380px]';
  if (!banner.link) return <div className={box}>{image}</div>;
  return /^https?:\/\//.test(banner.link)
    ? <a href={banner.link} target="_blank" rel="noopener noreferrer" className={box}>{image}</a>
    : <Link to={banner.link} className={box}>{image}</Link>;
}

export default function HeroCarousel() {
  const { data: side } = useHeroSideBanner();
  if (!side) return <HeroSlider withSide={false} />;
  return (
    <section className="container pt-4 md:pt-6">
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-4">
        <HeroSlider withSide />
        <SideBanner banner={side} />
      </div>
    </section>
  );
}

function HeroSlider({ withSide }: { withSide: boolean }) {
  const { data, isLoading } = useHeroSlides();
  const overlay = useSiteSettings().heroOverlay;
  const { t } = useI18n();
  const fmt = useFormat();
  const slides = (data ?? []).filter((s: HeroSlide) => s.isActive && s.image);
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

  if (isLoading) {
    const box = <div className={`${framed(withSide)} animate-pulse`} />;
    return withSide ? box : <section className="container pt-4 md:pt-6">{box}</section>;
  }

  if (count === 0) {
    return withSide ? <FallbackHero /> : <section className="container pt-4 md:pt-6"><FallbackHero /></section>;
  }

  const slide = slides[Math.min(current, count - 1)];
  // Admin overlay strength (0–50) → scrim opacity; a floor keeps text readable.
  const scrim = Math.min(0.8, Math.max(0.45, 0.35 + ((overlay?.enabled === false ? 10 : overlay?.bgOpacity ?? 20) / 100)));

  const Wrapper = withSide ? 'div' : 'section';
  return (
    <Wrapper
      className={withSide ? 'min-w-0' : 'container pt-4 md:pt-6'}
      aria-roledescription="carousel"
      aria-label={t('hero.label')}
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
      onFocusCapture={() => setHoverPaused(true)}
      onBlurCapture={() => setHoverPaused(false)}
    >
      <div
        className={framed(withSide)}
        onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => {
          if (touchX.current === null) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          if (Math.abs(dx) > 40) { go(dx < 0 ? 1 : -1); setUserPaused(true); }
          touchX.current = null;
        }}
      >
        <div
          key={slide.id ?? current}
          className="absolute inset-0 animate-in fade-in duration-500"
          role="group"
          aria-roledescription="slide"
          aria-label={t('hero.slide', { n: fmt.number(current + 1), total: fmt.number(count) })}
        >
          {/* The whole banner stays visible (contain); a blurred copy fills the frame's leftover bands. */}
          <img src={slide.image} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-110 object-cover blur-2xl" decoding="async" />
          <OptimizedImage
            src={slide.image}
            alt={slide.title || ''}
            widths={[640, 960, 1280, 1920]}
            sizes="100vw"
            priority={current === 0}
            placeholder={false}
            fit="contain"
            className="absolute inset-0"
          />
          <div
            className="absolute inset-0 md:hidden"
            style={{ background: `linear-gradient(to top, rgb(0 0 0 / ${scrim}) 0%, rgb(0 0 0 / ${scrim * 0.4}) 55%, transparent 100%)` }}
            aria-hidden="true"
          />
          <div
            className="absolute inset-0 hidden md:block"
            style={{ background: `linear-gradient(to right, rgb(0 0 0 / ${scrim}) 0%, rgb(0 0 0 / ${scrim * 0.45}) 45%, transparent 75%)` }}
            aria-hidden="true"
          />
          <div className="absolute inset-x-0 bottom-0 p-4 pb-12 text-white md:inset-y-0 md:flex md:max-w-[55%] md:flex-col md:justify-center md:p-10 lg:p-14">
            {slide.title && <h2 className="text-xl font-bold leading-snug md:text-3xl lg:text-4xl">{slide.title}</h2>}
            {slide.subtitle && <p className="mt-1.5 line-clamp-2 text-sm text-white/90 md:mt-3 md:text-lg">{slide.subtitle}</p>}
            <Cta slide={slide} />
          </div>
        </div>

        {count > 1 && (
          <>
            <button type="button" onClick={() => { go(-1); setUserPaused(true); }} aria-label={t('hero.prev')}
              className="absolute left-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg bg-background/90 text-foreground hover:bg-background md:inline-flex">
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => { go(1); setUserPaused(true); }} aria-label={t('hero.next')}
              className="absolute right-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg bg-background/90 text-foreground hover:bg-background md:inline-flex">
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="absolute bottom-1 right-2 flex items-center">
              {slides.map((s, i) => (
                <button key={s.id ?? i} type="button" onClick={() => { setCurrent(i); setUserPaused(true); }}
                  aria-label={t('hero.goTo', { n: fmt.number(i + 1) })} aria-current={i === current ? 'true' : undefined}
                  className="inline-flex h-11 w-11 items-center justify-center">
                  <span className={`block h-2 rounded-full transition-all ${i === current ? 'w-5 bg-white' : 'w-2 bg-white/60'}`} />
                </button>
              ))}
              {autoplay && (
                <button type="button" onClick={() => setUserPaused((p) => !p)} aria-label={userPaused ? t('hero.play') : t('hero.pause')}
                  className="ml-1 inline-flex h-10 w-10 items-center justify-center rounded-lg text-white hover:bg-white/15">
                  {userPaused ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </Wrapper>
  );
}
