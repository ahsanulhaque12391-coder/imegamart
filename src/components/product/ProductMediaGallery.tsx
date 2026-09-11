import { useState, useRef, useCallback, memo, useEffect } from 'react';
import { ChevronLeft, ChevronRight, Play, Volume2, VolumeX, Pause } from 'lucide-react';
import type { ProductMedia } from '@/types';
import OptimizedImage from '@/components/ui/optimized-image';

interface ProductMediaGalleryProps {
  images: string[];
  media?: ProductMedia[];
  productName: string;
  eager?: boolean;
  variantImages?: string[];
}

function buildMediaList(images: string[], media?: ProductMedia[], variantImages?: string[]): ProductMedia[] {
  const effectiveImages = variantImages && variantImages.length > 0
    ? [...variantImages, ...images.filter(img => !variantImages.includes(img))]
    : images;

  if (media && media.length > 0) {
    const videoMedia = media.filter(m => m.type !== 'image');
    const imageMedia = effectiveImages.map(url => ({ type: 'image' as const, url }));
    return [...imageMedia, ...videoMedia];
  }
  return effectiveImages.map(url => ({ type: 'image' as const, url }));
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
      { rootMargin: '200px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <div ref={ref} className={className}>
      {visible ? children : (
        <div className="absolute inset-0 flex items-center justify-center bg-secondary/30 animate-pulse rounded-2xl">
          <Play className="w-8 h-8 text-muted-foreground/30" />
        </div>
      )}
    </div>
  );
}

function VideoPlayer({ item, isActive }: { item: ProductMedia; isActive: boolean }) {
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
    if (!videoRef.current) return;
    if (videoRef.current.paused) {
      videoRef.current.play();
      setPlaying(true);
    } else {
      videoRef.current.pause();
      setPlaying(false);
    }
  }, []);

  if (item.type === 'youtube') {
    const ytId = getYouTubeId(item.url);
    if (!ytId) return null;
    return (
      <LazyEmbed className="absolute inset-0 w-full h-full">
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${ytId}?rel=0&modestbranding=1`}
          title="Product video"
          className="absolute inset-0 w-full h-full rounded-2xl"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      </LazyEmbed>
    );
  }

  if (item.type === 'vimeo') {
    const vimeoId = getVimeoId(item.url);
    if (!vimeoId) return null;
    return (
      <LazyEmbed className="absolute inset-0 w-full h-full">
        <iframe
          src={`https://player.vimeo.com/video/${vimeoId}?dnt=1&byline=0&portrait=0`}
          title="Product video"
          className="absolute inset-0 w-full h-full rounded-2xl"
          allow="autoplay; fullscreen; picture-in-picture"
          allowFullScreen
        />
      </LazyEmbed>
    );
  }

  return (
    <LazyEmbed className="absolute inset-0">
      <div className="absolute inset-0 group cursor-pointer" onClick={togglePlay}>
        <video
          ref={videoRef}
          src={item.url}
          poster={item.thumbnail}
          muted={muted}
          loop
          playsInline
          preload="none"
          className="w-full h-full object-cover rounded-2xl"
          onEnded={() => setPlaying(false)}
        />
        {!playing && (
          <div className="absolute inset-0 flex items-center justify-center bg-foreground/15 rounded-2xl">
            <div className="w-16 h-16 rounded-full bg-background/90 backdrop-blur-sm flex items-center justify-center shadow-lg">
              <Play className="w-7 h-7 text-primary ml-0.5" />
            </div>
          </div>
        )}
        <div className="absolute bottom-0 left-0 right-0 flex items-center justify-between p-3 bg-gradient-to-t from-foreground/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500 rounded-b-2xl">
          <button onClick={(e) => { e.stopPropagation(); togglePlay(); }} className="w-9 h-9 rounded-full bg-background/80 backdrop-blur-sm flex items-center justify-center">
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
          </button>
          <button onClick={(e) => { e.stopPropagation(); setMuted(!muted); }} className="w-9 h-9 rounded-full bg-background/80 backdrop-blur-sm flex items-center justify-center">
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    </LazyEmbed>
  );
}

function Thumbnail({ item, active, onClick, productName }: { item: ProductMedia; active: boolean; onClick: () => void; productName: string }) {
  const isVideo = item.type !== 'image';
  const thumbSrc = item.thumbnail ?? (item.type === 'youtube' ? `https://img.youtube.com/vi/${getYouTubeId(item.url) ?? ''}/mqdefault.jpg` : undefined);

  return (
    <button
      onClick={onClick}
      className={`relative w-14 h-14 md:w-[72px] md:h-[72px] rounded-2xl overflow-hidden shrink-0 transition-all duration-500 ${
        active ? 'ring-2 ring-primary shadow-sm scale-105' : 'opacity-50 hover:opacity-75'
      }`}
    >
      {thumbSrc || item.type === 'image' ? (
        <OptimizedImage src={thumbSrc || item.url} alt={item.alt || `${productName} thumbnail`} widths={[64, 128]} placeholder={false} className="w-full h-full rounded-2xl" />
      ) : (
        <div className="w-full h-full bg-secondary/30 flex items-center justify-center rounded-2xl">
          <Play className="w-4 h-4 text-muted-foreground/30" />
        </div>
      )}
      {isVideo && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="w-5 h-5 rounded-full bg-foreground/50 flex items-center justify-center">
            <Play className="w-2.5 h-2.5 text-background ml-px" />
          </div>
        </div>
      )}
    </button>
  );
}

function ProductMediaGallery({ images, media, productName, eager, variantImages }: ProductMediaGalleryProps) {
  const mediaList = buildMediaList(images, media, variantImages);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setActiveIndex(0);
  }, [variantImages]);

  const current = mediaList[activeIndex] || mediaList[0];
  if (!current) return null;

  const next = () => setActiveIndex(i => (i + 1) % mediaList.length);
  const prev = () => setActiveIndex(i => (i - 1 + mediaList.length) % mediaList.length);

  return (
    <div>
      {/* Main display */}
      <div className="relative aspect-[4/5] bg-secondary/15 rounded-3xl overflow-hidden">
        {current.type === 'image' ? (
          <OptimizedImage
            src={current.url}
            alt={current.alt || productName}
            loading={eager ? 'eager' : 'lazy'}
            widths={[400, 640, 960]}
            className="w-full h-full"
          />
        ) : (
          <VideoPlayer item={current} isActive={true} />
        )}

        {mediaList.length > 1 && (
          <>
            <button onClick={prev} className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-background/70 backdrop-blur-xl flex items-center justify-center shadow-sm z-10 transition-all duration-500 hover:bg-background/90 hover:scale-105">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button onClick={next} className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-background/70 backdrop-blur-xl flex items-center justify-center shadow-sm z-10 transition-all duration-500 hover:bg-background/90 hover:scale-105">
              <ChevronRight className="w-4 h-4" />
            </button>
          </>
        )}

        {mediaList.length > 1 && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-2 z-10">
            {mediaList.map((_, i) => (
              <button key={i} onClick={() => setActiveIndex(i)}
                className={`rounded-full transition-all duration-500 ${i === activeIndex ? 'bg-foreground w-6 h-1.5' : 'bg-foreground/20 w-1.5 h-1.5'}`} />
            ))}
          </div>
        )}

        {mediaList.length > 1 && (
          <span className="absolute top-4 left-4 bg-foreground/50 backdrop-blur-sm text-background text-[10px] font-medium px-2.5 py-1 rounded-full z-10">
            {activeIndex + 1}/{mediaList.length}
          </span>
        )}
      </div>

      {/* Thumbnails */}
      {mediaList.length > 1 && (
        <div className="flex gap-2.5 mt-3 overflow-x-auto py-1 px-0.5">
          {mediaList.map((item, i) => (
            <Thumbnail key={`${item.url}-${i}`} item={item} active={i === activeIndex} onClick={() => setActiveIndex(i)} productName={productName} />
          ))}
        </div>
      )}
    </div>
  );
}

export default memo(ProductMediaGallery);
