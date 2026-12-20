import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { useHeroSlides } from '@/hooks/useSettings';
import OptimizedImage, { backdropSrc } from '@/components/ui/optimized-image';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import type { HeroSlide } from '@/types';

const AUTOPLAY_MS = 6000;
// One full-width 5:2 banner (FIX-01). Text lives in the artwork; upload 1000×400 slides.
const frame = 'group relative aspect-[5/2] w-full overflow-hidden rounded-[12px] bg-photo md:rounded-banner';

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

export default function HeroCarousel() {
  const { data, isLoading } = useHeroSlides();
  const active = (data ?? []).filter((s: HeroSlide) => s.isActive && s.image);
  if (!isLoading && active.length === 0) return null;
  return (
    <section className="container pt-4 md:pt-6">
      <HeroSlider slides={active} isLoading={isLoading} />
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
  if (count === 0) return null;

  const slide = slides[Math.min(current, count - 1)];
  // Guard: admin data once had a literal alt="..." string saved as the
  // title, which rendered as a headline over the artwork. Any title/
  // subtitle that looks like an HTML attribute is alt text, not overlay
  // copy — use it as the image alt and never render it. Overlay (incl.
  // the CTA button) shows only for real overlay copy, so artwork with
  // baked-in text/button never gets a double Shop Now.
  const attrLike = (v?: string) => !!v && /^\s*(alt|title|src)\s*=/i.test(v.trim());
  const clean = (v?: string) => (attrLike(v) ? undefined : v?.trim() || undefined);
  const overlayTitle = clean(slide.title);
  const overlaySubtitle = clean(slide.subtitle);
  const overlayCta = overlayTitle || overlaySubtitle ? clean(slide.ctaText) : undefined;
  const altText = (attrLike(slide.title)
    ? slide.title!.replace(/^\s*alt\s*=\s*["']?/i, '').replace(/["']\s*$/, '')
    : overlayTitle || overlaySubtitle || 'Offer banner');
  // Desktop hover only: 36px white circles, no shadow. Touch users swipe.
  const arrow = 'absolute top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-card text-foreground opacity-0 transition-opacity hover:bg-secondary focus-visible:opacity-100 group-hover:opacity-100 md:inline-flex';

  return (
    <div>
      <div
        className={frame}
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
            <Banner src={slide.image} alt={altText} sizes="(min-width: 1024px) 1248px, 60vw" priority={current === 0} />
            {(overlayTitle || overlaySubtitle) && (
              <span className="absolute inset-0 flex max-w-[70%] flex-col justify-center p-5 md:p-10">
                {overlayTitle && <span className="font-heading text-2xl font-bold leading-tight text-foreground md:text-4xl">{overlayTitle}</span>}
                {overlaySubtitle && <span className="mt-2 text-sm text-foreground/80 md:text-base">{overlaySubtitle}</span>}
                {overlayCta && <span className="mt-4 inline-flex h-11 w-fit items-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground">{overlayCta}</span>}
              </span>
            )}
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
          </>
        )}
      </div>

      {/* Slim indicators below the banner: 3px dashes, active 28px red, others 14px line-grey, each with a 44px tap area. */}
      {count > 1 && (
        <div className="mt-3 flex items-center justify-between">
          <div className="-ml-2.5 flex items-center">
            {slides.map((s, i) => (
              <button key={s.id ?? i} type="button" onClick={() => { setCurrent(i); setUserPaused(true); }}
                aria-label={t('hero.goTo', { n: fmt.number(i + 1) })} aria-current={i === current ? 'true' : undefined}
                className="inline-flex h-11 min-w-11 items-center justify-center px-1.5">
                <span className={`block h-[3px] rounded-full transition-[width,background-color] ${i === current ? 'w-7 bg-primary' : 'w-3.5 bg-border'}`} />
              </button>
            ))}
          </div>
          {autoplay && (
            <button type="button" onClick={() => setUserPaused((p) => !p)} aria-label={userPaused ? t('hero.play') : t('hero.pause')} aria-pressed={userPaused}
              className="inline-flex min-h-11 items-center gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground">
              {userPaused ? <Play className="h-3 w-3" aria-hidden="true" /> : <Pause className="h-3 w-3" aria-hidden="true" />}
              {userPaused ? t('hero.playShort') : t('hero.pauseShort')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
