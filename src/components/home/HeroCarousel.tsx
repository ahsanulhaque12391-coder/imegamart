import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useHeroSlides } from '@/hooks/useSettings';
import OptimizedImage, { backdropSrc, describedVariants } from '@/components/ui/optimized-image';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import type { HeroSlide } from '@/types';
import { useSiteSettings, type HeroTileSettings } from '@/lib/siteSettings';
import { fillsFrame, HERO_SIZES, HERO_WIDTHS } from '@/lib/heroPhoto';
import { storeLink } from '@/lib/storeLinks';

const AUTOPLAY_MS = 6000;
// One full-width 5:2 banner (FIX-01). Text lives in the artwork; upload 1000×400 slides.
const frame = 'group relative aspect-[1718/916] w-full select-none overflow-hidden rounded-xl bg-gray-100 shadow-[0_1px_4px_rgba(15,23,42,0.06)]';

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
    const { width, height } = describedVariants(src);
    if (fillsFrame(width, height)) return;
    const probe = new Image();
    probe.src = backdropSrc(src); // smallest variant: tiny and usually cached
    probe.onload = () => setFill(edgeFill(probe));
    return () => { probe.onload = null; };
  }, [src]);
  return (
    <>
      <div aria-hidden="true" className="absolute inset-0" style={fill ? { background: fill } : undefined} />
      <OptimizedImage src={src} alt={alt} widths={HERO_WIDTHS} sizes={sizes} priority={priority} placeholder={false} fit="contain" className="absolute inset-0" />
    </>
  );
}

function MaybeLink({ to, className, children }: { to?: string; className: string; children: React.ReactNode }) {
  if (!to) return <div className={className}>{children}</div>;
  return /^https?:\/\//.test(to)
    ? <a href={to} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>
    : <Link to={storeLink(to)} className={className}>{children}</Link>;
}

const TILE_TONES: Record<HeroTileSettings['tone'], string> = {
  red: 'bg-gradient-to-br from-primary to-[#ff5a66] text-white',
  navy: 'bg-foreground text-white',
  pink: 'bg-[#fdeef0] text-foreground',
};

export default function HeroCarousel() {
  const { data, isLoading } = useHeroSlides();
  const { heroTiles } = useSiteSettings();
  const active = (data ?? []).filter((s: HeroSlide) => s.isActive && s.image);
  const tiles = heroTiles.filter((tile) => tile.enabled && (tile.title.trim() || tile.image));
  if (!isLoading && active.length === 0) return null;
  return (
    <section className="mx-auto min-w-0 max-w-7xl px-3 pt-4 sm:px-6 sm:pt-5 lg:px-8">
      <div className="flex flex-col items-stretch gap-3.5 sm:gap-4">
        <div className={`grid w-full grid-cols-1 items-stretch gap-3 sm:gap-3.5 ${tiles.length ? 'lg:grid-cols-[2.05fr_1fr]' : ''}`}>
          <HeroSlider slides={active} isLoading={isLoading} sizes={tiles.length > 0 ? HERO_SIZES.besideTiles : HERO_SIZES.alone} />
          {tiles.length > 0 && (
            <div className={`hidden h-full min-h-0 gap-3.5 lg:grid ${tiles.length > 1 ? 'grid-rows-2' : 'grid-rows-1'}`}>
              {tiles.map((tile, i) => (
                <MaybeLink key={i} to={tile.link || undefined}
                  className={`group relative min-h-0 overflow-hidden rounded-xl shadow-[0_1px_4px_rgba(15,23,42,0.06)] ${TILE_TONES[tile.tone] || TILE_TONES.red}`}>
                  {tile.image && (
                    <OptimizedImage src={tile.image} alt={tile.title || 'I Mega Mart offer'} widths={[480, 800, 1200]} sizes="(min-width: 1280px) 394px, 339px" fit="cover" placeholder={false} className="absolute inset-0 transition-transform duration-300 group-hover:scale-[1.03]" />
                  )}
                  {(tile.title.trim() || tile.subtitle.trim()) && (
                    <span className={`absolute inset-0 flex flex-col items-center justify-center p-5 text-center ${tile.image ? 'bg-gradient-to-t from-black/60 via-black/25 to-black/10 text-white [text-shadow:0_1px_10px_rgba(0,0,0,0.6)]' : ''}`}>
                      {tile.title.trim() && <span className="mb-1 line-clamp-2 text-lg font-bold">{tile.title}</span>}
                      {tile.subtitle && <span className="line-clamp-2 text-xs font-medium opacity-85">{tile.subtitle}</span>}
                    </span>
                  )}
                </MaybeLink>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function HeroSlider({ slides, isLoading, sizes }: { slides: HeroSlide[]; isLoading: boolean; sizes: string }) {
  const { t } = useI18n();
  const fmt = useFormat();
  const [current, setCurrent] = useState(0);
  const [userPaused, setUserPaused] = useState(false);
  // The first slide stands on the screen already (first HTML); only the ones after it fade in.
  const [moved, setMoved] = useState(false);
  const [hoverPaused, setHoverPaused] = useState(false);
  const touchX = useRef<number | null>(null);
  const count = slides.length;
  const autoplay = count > 1 && !prefersReducedMotion();

  useEffect(() => { if (current >= count && count > 0) setCurrent(0); }, [current, count]);

  const go = useCallback((delta: number) => {
    if (count <= 1) return;
    setMoved(true);
    setCurrent((i) => (i + delta + count) % count);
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
  const arrow = 'absolute top-1/2 z-20 hidden h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/95 text-gray-700 shadow-md transition-all hover:bg-white hover:text-primary sm:flex sm:h-9 sm:w-9';

  return (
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
        <MaybeLink key={slide.id ?? current} to={slide.ctaLink} className={`absolute inset-0 block ${moved ? 'animate-in fade-in duration-300' : ''}`}>
          <span role="group" aria-roledescription="slide"
            aria-label={t('hero.slide', { n: fmt.number(current + 1), total: fmt.number(count) })}>
            <Banner src={slide.image} alt={altText} sizes={sizes} priority={current === 0} />
            {(overlayTitle || overlaySubtitle) && (<>
              <span className="absolute inset-0 bg-gradient-to-r from-white/90 via-white/60 to-transparent" aria-hidden="true" /><span className="absolute inset-0 flex max-w-[80%] min-w-0 flex-col justify-center p-4 sm:max-w-[62%] sm:p-8 sm:pl-14">
                {overlayTitle && <span className="line-clamp-2 font-heading text-base font-bold min-[380px]:text-lg leading-tight text-foreground sm:text-3xl">{overlayTitle}</span>}
                {overlaySubtitle && <span className="mt-1.5 line-clamp-2 text-xs text-foreground/80 sm:text-sm">{overlaySubtitle}</span>}
                {overlayCta && <span className="mt-3 inline-flex h-9 w-fit items-center whitespace-nowrap rounded-lg bg-primary px-4 text-xs sm:mt-4 sm:h-11 sm:px-5 sm:text-sm font-semibold text-primary-foreground">{overlayCta}</span>}
              </span></>
            )}
          </span>
        </MaybeLink>

        {count > 1 && (
          <>
            <button type="button" onClick={() => { go(-1); setUserPaused(true); }} aria-label={t('hero.prev')} className={`${arrow} left-3`} >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => { go(1); setUserPaused(true); }} aria-label={t('hero.next')} className={`${arrow} right-3`}>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </>
        )}
        {count > 1 && (
          <div className="absolute bottom-2.5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 sm:bottom-3">
            {slides.map((sl, i) => (
              <button key={sl.id ?? i} type="button" onClick={() => { setMoved(true); setCurrent(i); setUserPaused(true); }}
                aria-label={t('hero.goTo', { n: fmt.number(i + 1) })} aria-current={i === current ? 'true' : undefined}
                className={`h-1.5 cursor-pointer rounded-full shadow-sm transition-all ${i === current ? 'w-5 bg-primary sm:w-6' : 'w-1.5 bg-white/85 hover:bg-white'}`} />
            ))}
          </div>
        )}
      </div>
  );
}
