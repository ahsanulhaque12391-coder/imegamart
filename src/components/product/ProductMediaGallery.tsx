import { useState, useRef, useCallback, memo, useEffect } from 'react';
import { ChevronLeft, ChevronRight, Play, Volume2, VolumeX, Pause } from 'lucide-react';
import type { ProductMedia } from '@/types';
import OptimizedImage from '@/components/ui/optimized-image';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';

interface ProductMediaGalleryProps {
  images: string[];
  media?: ProductMedia[];
  productName: string;
  eager?: boolean;
  variantImages?: string[];
}

function buildMediaList(images: string[], media?: ProductMedia[], variantImages?: string[]): ProductMedia[] {
  const effectiveImages = (variantImages && variantImages.length > 0
    ? [...variantImages, ...images.filter((img) => !variantImages.includes(img))]
    : images
  ).filter((url) => url && url !== '/placeholder.svg');

  const imageMedia = effectiveImages.map((url) => ({ type: 'image' as const, url }));
  const videoMedia = (media ?? []).filter((m) => m.type !== 'image');
  return [...imageMedia, ...videoMedia];
}

function getYouTubeId(url: string): string | null {
  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return m?.[1] ?? null;
}

function getVimeoId(url: string): string | null {
  const m = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  return m?.[1] ?? null;
}

function LazyEmbed({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setVisible(true); obs.disconnect(); } },
      { rootMargin: '200px' },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <div ref={ref} className={className}>
      {visible ? children : (
        <div className="absolute inset-0 flex items-center justify-center bg-secondary">
          <Play className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}

function VideoPlayer({ item, isActive, title }: { item: ProductMedia; isActive: boolean; title: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);

  useEffect(() => {
    if (!isActive && videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
      setPlaying(false);
    }
  }, [isActive]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) { void v.play(); setPlaying(true); } else { v.pause(); setPlaying(false); }
  }, []);

  if (item.type === 'youtube') {
    const ytId = getYouTubeId(item.url);
    if (!ytId) return null;
    return (
      <LazyEmbed className="absolute inset-0 h-full w-full">
        <iframe src={`https://www.youtube-nocookie.com/embed/${ytId}?rel=0&modestbranding=1`} title={title}
          className="absolute inset-0 h-full w-full" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
      </LazyEmbed>
    );
  }

  if (item.type === 'vimeo') {
    const vimeoId = getVimeoId(item.url);
    if (!vimeoId) return null;
    return (
      <LazyEmbed className="absolute inset-0 h-full w-full">
        <iframe src={`https://player.vimeo.com/video/${vimeoId}?dnt=1&byline=0&portrait=0`} title={title}
          className="absolute inset-0 h-full w-full" allow="autoplay; fullscreen; picture-in-picture" allowFullScreen />
      </LazyEmbed>
    );
  }

  return (
    <LazyEmbed className="absolute inset-0">
      <video ref={videoRef} src={item.url} poster={item.thumbnail} muted={muted} loop playsInline preload="none"
        className="h-full w-full object-contain" onEnded={() => setPlaying(false)} aria-label={title} />
      <div className="absolute bottom-3 left-3 flex gap-2">
        <button type="button" onClick={togglePlay} className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-background/95 text-foreground shadow-raised" aria-label={playing ? 'Pause' : 'Play'}>
          {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
        </button>
        <button type="button" onClick={() => setMuted((m) => !m)} className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-background/95 text-foreground shadow-raised" aria-label={muted ? 'Unmute' : 'Mute'}>
          {muted ? <VolumeX className="h-4 w-4" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
        </button>
      </div>
    </LazyEmbed>
  );
}

function ProductMediaGallery({ images, media, productName, eager, variantImages }: ProductMediaGalleryProps) {
  const mediaList = buildMediaList(images, media, variantImages);
  const [activeIndex, setActiveIndex] = useState(0);
  const touchX = useRef<number | null>(null);
  const { t } = useI18n();
  const fmt = useFormat();

  useEffect(() => { setActiveIndex(0); }, [variantImages]);

  const count = mediaList.length;
  const current = mediaList[activeIndex] || mediaList[0];
  const go = (delta: number) => setActiveIndex((i) => (i + delta + count) % count);

  const frame = 'relative aspect-square w-full overflow-hidden rounded-xl border border-border bg-white';

  if (!current) {
    return <OptimizedImage src="" alt={productName} fallbackLabel className={frame} />;
  }

  return (
    <div
      onKeyDown={(e) => {
        if (count < 2) return;
        if (e.key === 'ArrowRight') go(1);
        if (e.key === 'ArrowLeft') go(-1);
      }}
    >
      <div
        className={frame}
        onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => {
          if (touchX.current === null || count < 2) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
          touchX.current = null;
        }}
      >
        {current.type === 'image' ? (
          <OptimizedImage
            key={current.url}
            src={current.url}
            alt={count > 1 ? `${productName} — ${t('product.imageCount', { n: fmt.number(activeIndex + 1), total: fmt.number(count) })}` : productName}
            priority={eager && activeIndex === 0}
            widths={[480, 720, 960]}
            fit="contain"
            fallbackLabel
            className="absolute inset-0 p-4 md:p-6"
          />
        ) : (
          <VideoPlayer item={current} isActive title={t('product.video')} />
        )}

        {count > 1 && (
          <>
            <button type="button" onClick={() => go(-1)} aria-label={t('product.prevImage')}
              className="absolute left-2 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg border border-border bg-background/95 text-foreground hover:bg-background">
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => go(1)} aria-label={t('product.nextImage')}
              className="absolute right-2 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg border border-border bg-background/95 text-foreground hover:bg-background">
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
            <span className="absolute bottom-3 right-3 rounded-md bg-foreground/75 px-2 py-0.5 text-xs font-medium tabular-nums text-background" aria-hidden="true">
              {fmt.number(activeIndex + 1)}/{fmt.number(count)}
            </span>
          </>
        )}
      </div>

      {count > 1 && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
          {mediaList.map((item, i) => {
            const thumb = item.type === 'image'
              ? item.url
              : item.thumbnail ?? (item.type === 'youtube' ? `https://img.youtube.com/vi/${getYouTubeId(item.url) ?? ''}/mqdefault.jpg` : undefined);
            return (
              <button
                key={`${item.url}-${i}`}
                type="button"
                onClick={() => setActiveIndex(i)}
                aria-label={item.type === 'image' ? t('product.viewImage', { n: fmt.number(i + 1) }) : t('product.video')}
                aria-current={i === activeIndex ? 'true' : undefined}
                className={`relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 bg-white transition-colors ${i === activeIndex ? 'border-foreground' : 'border-border hover:border-foreground/40'}`}
              >
                {thumb ? (
                  <OptimizedImage src={thumb} alt="" widths={[128]} fit="contain" placeholder={false} className="h-full w-full p-1" />
                ) : (
                  <span className="flex h-full w-full items-center justify-center bg-secondary"><Play className="h-4 w-4" aria-hidden="true" /></span>
                )}
                {item.type !== 'image' && (
                  <span className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-foreground/70"><Play className="h-3 w-3 text-background" /></span>
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default memo(ProductMediaGallery);
