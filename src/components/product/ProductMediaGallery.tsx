import { useState, useRef, useCallback, memo, useEffect, useMemo } from 'react';
import { ChevronLeft, ChevronRight, Play, Volume2, VolumeX, Pause } from 'lucide-react';
import type { ProductMedia } from '@/types';
import OptimizedImage from '@/components/ui/optimized-image';
import YouTubeVideo from '@/components/product/YouTubeVideo';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { toGalleryVideos, type GalleryVideo } from '@/lib/productMedia';
import { PHOTO_SIZES, PHOTO_WIDTHS } from '@/lib/productPhoto';
import { youtubeThumbnailUrl } from '@/lib/youtube';

interface ProductMediaGalleryProps {
  images: string[];
  media?: ProductMedia[];
  productName: string;
  eager?: boolean;
  variantImages?: string[];
}

type GalleryItem = { kind: 'image'; key: string; url: string } | GalleryVideo;

/** Photos first — the gallery always opens on a photo — then any validated videos. */
function buildMediaList(images: string[], media?: ProductMedia[], variantImages?: string[]): GalleryItem[] {
  const effectiveImages = (variantImages && variantImages.length > 0
    ? [...variantImages, ...images.filter((img) => !variantImages.includes(img))]
    : images
  ).filter((url) => url && url !== '/placeholder.svg');

  const imageItems = effectiveImages.map((url, i) => ({ kind: 'image' as const, key: `img-${i}-${url}`, url }));
  return [...imageItems, ...toGalleryVideos(media)];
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

/** An uploaded MP4/WebM. Loads nothing and stays still until the shopper opens it (`start`) or presses play; starts muted. */
function FileVideo({ url, thumbnail, title, start }: { url: string; thumbnail?: string; title: string; start: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play(); else v.pause();
  }, []);

  return (
    <LazyEmbed className="absolute inset-0">
      <video ref={videoRef} src={url} poster={thumbnail} muted={muted} loop playsInline preload="none" autoPlay={start}
        className="h-full w-full object-contain" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} aria-label={title} />
      <div className="absolute bottom-3 left-3 flex gap-2">
        <button type="button" onClick={togglePlay} className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-background/95 text-foreground shadow-overlay" aria-label={playing ? 'Pause' : 'Play'}>
          {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
        </button>
        <button type="button" onClick={() => setMuted((m) => !m)} className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-background/95 text-foreground shadow-overlay" aria-label={muted ? 'Unmute' : 'Mute'}>
          {muted ? <VolumeX className="h-4 w-4" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
        </button>
      </div>
    </LazyEmbed>
  );
}

function ProductMediaGallery({ images, media, productName, eager, variantImages }: ProductMediaGalleryProps) {
  const mediaList = useMemo(() => buildMediaList(images, media, variantImages), [images, media, variantImages]);
  const [activeIndex, setActiveIndex] = useState(0);
  const touchX = useRef<number | null>(null);
  const { t } = useI18n();
  const fmt = useFormat();

  useEffect(() => { setActiveIndex(0); }, [variantImages]);

  const count = mediaList.length;
  const current = mediaList[activeIndex] || mediaList[0];
  const go = (delta: number) => setActiveIndex((i) => (i + delta + count) % count);
  const videoCount = mediaList.filter((m) => m.kind !== 'image').length;

  // 4:5 is the shape product photos are shot in here, so they fill the box; any other shape still shows whole.
  // 1:1 full-bleed photo (FIX-01 §5); videos keep the same square frame.
  const frame = 'relative aspect-square w-full overflow-hidden rounded-card bg-photo';

  if (!current) {
    return <OptimizedImage src="" alt={productName} fallbackLabel className={frame} />;
  }

  const videoLabel = (item: GalleryItem) => {
    const n = mediaList.filter((m) => m.kind !== 'image').indexOf(item as GalleryVideo) + 1;
    return videoCount > 1 ? `${t('product.video')} ${fmt.number(n)}` : t('product.video');
  };
  const videoTitle = `${t('product.video')} — ${productName}`;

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
          if (touchX.current === null || count < 2 || current.kind !== 'image') return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
          touchX.current = null;
        }}
      >
        {current.kind === 'image' ? (
          <OptimizedImage
            key={current.url}
            src={current.url}
            alt={count > 1 ? `${productName} — ${t('product.imageCount', { n: fmt.number(activeIndex + 1), total: fmt.number(count) })}` : productName}
            priority={eager && activeIndex === 0}
            widths={PHOTO_WIDTHS}
            sizes={PHOTO_SIZES}
            fit="cover"
            fallbackLabel
            className="absolute inset-0"
          />
        ) : current.kind === 'youtube' ? (
          <YouTubeVideo key={current.key} video={current.video} title={videoTitle} />
        ) : current.kind === 'vimeo' ? (
          <LazyEmbed key={current.key} className="absolute inset-0 h-full w-full">
            <iframe src={`https://player.vimeo.com/video/${current.vimeoId}?dnt=1&byline=0&portrait=0`} title={videoTitle}
              className="absolute inset-0 h-full w-full" allow="fullscreen; picture-in-picture" allowFullScreen />
          </LazyEmbed>
        ) : (
          <FileVideo key={current.key} url={current.url} thumbnail={current.thumbnail} title={videoTitle} start={activeIndex > 0} />
        )}

        {/* Over a video these would sit on the player's own controls; the
            thumbnail row below keeps every photo one tap away instead. */}
        {count > 1 && current.kind === 'image' && (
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
            const selected = i === activeIndex;
            const ring = selected ? 'border-primary' : 'border-border hover:border-foreground/40';
            if (item.kind === 'image') {
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveIndex(i)}
                  aria-label={t('product.viewImage', { n: fmt.number(i + 1) })}
                  aria-current={selected ? 'true' : undefined}
                  className={`relative h-16 w-16 shrink-0 overflow-hidden rounded-[8px] border-2 bg-photo transition-colors ${ring}`}
                >
                  <OptimizedImage src={item.url} alt="" widths={[128, 256]} sizes="64px" fit="cover" placeholder={false} className="h-full w-full" />
                </button>
              );
            }
            const thumb = item.kind === 'youtube'
              ? youtubeThumbnailUrl(item.video.id)
              : item.kind === 'file' ? item.thumbnail : undefined;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveIndex(i)}
                aria-current={selected ? 'true' : undefined}
                className={`flex h-16 shrink-0 items-center gap-2 rounded-[8px] border-2 bg-card py-1 pl-1 pr-3 transition-colors ${ring}`}
              >
                <span className="relative flex h-full w-16 items-center justify-center overflow-hidden rounded-md bg-foreground" aria-hidden="true">
                  {thumb && <img src={thumb} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" decoding="async" />}
                  <span className="relative inline-flex h-7 w-7 items-center justify-center rounded-full bg-card/95">
                    <Play className="ml-0.5 h-3.5 w-3.5 text-foreground" fill="currentColor" />
                  </span>
                </span>
                <span className="whitespace-nowrap text-sm font-semibold text-foreground">{videoLabel(item)}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default memo(ProductMediaGallery);
