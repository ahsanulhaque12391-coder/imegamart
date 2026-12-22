import { useState, useRef, useEffect, forwardRef, type ImgHTMLAttributes } from 'react';
import { ImageOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';

interface OptimizedImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src?: string;
  alt: string;
  /** Widths for srcSet generation (Unsplash/CDN URLs only) */
  widths?: number[];
  /** Show shimmer placeholder while loading */
  placeholder?: boolean;
  /** Aspect ratio class e.g. "aspect-square" */
  aspectRatio?: string;
  /** High priority loading (above the fold) */
  priority?: boolean;
  /** `contain` keeps the full product silhouette (packshots); `cover` fills the box (banners). */
  fit?: 'cover' | 'contain';
  /** Show "no photo" text in the fallback state (large boxes only). */
  fallbackLabel?: boolean;
}

/** The legacy placeholder is treated as "no photo" — never as a product image. */
const PLACEHOLDER_SRC = '/placeholder.svg';

function isDataUri(src: string): boolean {
  return src.startsWith('data:');
}

/**
 * Re-point a remote image URL at a different width.
 *
 * Parsed, not spliced. The previous version stripped `[?&]w=\d+` with a regex
 * and then appended `?w=…`, which breaks the moment `w` is the FIRST query
 * parameter: `…9da?w=1920&q=80` lost its `?`, so the leftover `&q=80` ended up
 * in the PATH and Unsplash answered 404. That is the exact shape the hero and
 * product images are stored in, so the images simply did not load.
 */
export function withImageParams(src: string, width: number, quality: number): string {
  try {
    const url = new URL(src);
    url.searchParams.set('w', String(width));
    url.searchParams.set('q', String(quality));
    url.searchParams.set('auto', 'format');
    return url.toString();
  } catch {
    // Not an absolute URL we can parse — leave it exactly as it came in
    // rather than risk mangling it further.
    return src;
  }
}

function buildSrcSet(src: string, widths: number[]): string | undefined {
  if (!src || isDataUri(src) || !src.includes('unsplash.com')) return undefined;
  return widths
    .map(w => `${withImageParams(src, w, 75)} ${w}w`)
    .join(', ');
}

/**
 * A self-describing local image written by the lossless WebP pipeline
 * (bin/convert_images.php, upload.php): /dir/name(.ll)?.ext?iw=W&ih=H&v=480,960
 * means /dir/name.w480.webp and /dir/name.w960.webp exist next to it. Plain URLs
 * (no descriptor) are rendered exactly as before.
 */
export function describedVariants(src: string): { srcSet?: string; width?: number; height?: number } {
  const q = src.indexOf('?');
  if (q < 0 || !src.startsWith('/') || src.startsWith('//')) return {};
  const params = new URLSearchParams(src.slice(q + 1));
  const iw = Number(params.get('iw'));
  const ih = Number(params.get('ih'));
  if (!Number.isInteger(iw) || !Number.isInteger(ih) || iw <= 0 || ih <= 0) return {};
  const path = src.slice(0, q);
  const m = path.match(/^(\/(?:[^/?#]+\/)*)([^/?#]+?)(?:\.ll)?\.(?:jpe?g|png|gif|webp)$/i);
  const widths = (params.get('v') || '').split(',').map(Number).filter((w) => Number.isInteger(w) && w > 0 && w < iw).sort((a, b) => a - b);
  if (!m || widths.length === 0) return { width: iw, height: ih };
  const [, dir, stem] = m;
  return { srcSet: [...widths.map((w) => `${dir}${stem}.w${w}.webp ${w}w`), `${path} ${iw}w`].join(', '), width: iw, height: ih };
}

/**
 * Start downloading the image that will be the largest paint (a hero or the
 * product photo) as soon as its URL is known, instead of when React commits
 * the <img>. The preload uses the same srcset/sizes as the image, so the
 * browser picks the same candidate and reuses the download.
 */
export function preloadImage(src: string | undefined, sizes: string): void {
  if (typeof document === 'undefined' || !src || isDataUri(src) || src === PLACEHOLDER_SRC) return;
  const described = describedVariants(src);
  const key = described.srcSet ?? src;
  if (document.head.querySelector(`link[rel="preload"][as="image"][data-key="${CSS.escape(key)}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'preload';
  link.as = 'image';
  link.setAttribute('data-key', key);
  link.setAttribute('fetchpriority', 'high');
  if (described.srcSet) {
    link.setAttribute('imagesrcset', described.srcSet);
    link.setAttribute('imagesizes', sizes);
  } else {
    link.href = optimizedSrc(src);
  }
  document.head.appendChild(link);
}

/**
 * Smallest known variant of an image — for blurred backdrops, which only need a
 * few dozen pixels. The hero was downloading the full 1920px original twice
 * (once sharp, once just to blur it), ~250KB per slide for a blur.
 */
export function backdropSrc(src: string): string {
  const smallest = describedVariants(src).srcSet?.split(', ')[0]?.split(' ')[0];
  if (smallest) return smallest;
  return src.includes('unsplash.com') ? withImageParams(src, 64, 30) : src;
}

function buildSizes(widths: number[]): string {
  const sorted = [...widths].sort((a, b) => a - b);
  if (sorted.length <= 1) return '100vw';
  return sorted
    .slice(0, -1)
    .map(w => `(max-width: ${w}px) ${w}px`)
    .concat([`${sorted[sorted.length - 1]}px`])
    .join(', ');
}

function optimizedSrc(src: string, width?: number): string {
  if (isDataUri(src) || !src.includes('unsplash.com')) return src;
  return withImageParams(src, width || 800, 80);
}

const OptimizedImage = forwardRef<HTMLDivElement, OptimizedImageProps>(({
  src,
  alt,
  widths = [320, 640, 960, 1280],
  placeholder = true,
  aspectRatio,
  className,
  loading,
  decoding,
  priority = false,
  fit = 'cover',
  fallbackLabel = false,
  sizes: sizesProp,
  ...rest
}, ref) => {
  const normalizedSrc = typeof src === 'string' ? src.trim() : '';
  const missing = !normalizedSrc || normalizedSrc === PLACEHOLDER_SRC;
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const noImageText = useI18n((s) => s.t)('common.noImage');

  const effectiveLoading = priority ? 'eager' : (loading ?? 'lazy');
  const effectiveDecoding = priority ? 'sync' : (decoding ?? 'async');

  useEffect(() => {
    setLoaded(false);
    setError(false);
    const checkComplete = () => {
      if (imgRef.current?.complete && imgRef.current?.naturalWidth > 0) setLoaded(true);
    };
    checkComplete();
    // Some browsers (Brave, Firefox strict) may not fire onLoad reliably.
    const timer = setTimeout(() => {
      checkComplete();
      if (!imgRef.current?.complete) setLoaded(true);
    }, 3000);
    return () => clearTimeout(timer);
  }, [normalizedSrc]);

  if (missing || error) {
    return (
      <div
        ref={ref}
        role="img"
        aria-label={alt}
        className={cn('relative flex flex-col items-center justify-center gap-1.5 overflow-hidden bg-photo text-muted-foreground', aspectRatio, className)}
      >
        <ImageOff className="h-6 w-6 opacity-70" aria-hidden="true" />
        {fallbackLabel && <span className="px-2 text-center text-xs font-medium">{noImageText}</span>}
      </div>
    );
  }

  const described = describedVariants(normalizedSrc);
  // Cap described variants at the largest width the caller asked for: a card
  // slot must never be offered the 960/1280 file, and the gallery stops at
  // 720. Older images without the smaller derivatives simply offer what
  // exists (graceful until convert_images.php is rerun on the server).
  const maxW = widths.length ? Math.max(...widths) : 0;
  let describedSrcSet = described.srcSet;
  if (describedSrcSet && maxW > 0) {
    const entries = describedSrcSet.split(', ').map((e) => {
      const m = e.match(/^(\S+) (\d+)w$/);
      return m ? { url: m[1], w: Number(m[2]) } : null;
    }).filter(Boolean) as { url: string; w: number }[];
    const capped = entries.filter((e) => e.w <= maxW);
    const chosen = capped.length ? capped : entries.slice(0, 1);
    describedSrcSet = chosen.map((e) => `${e.url} ${e.w}w`).join(', ');
  }
  const srcSet = describedSrcSet ?? buildSrcSet(normalizedSrc, widths);
  // The caller's layout sizes win — ignoring them made every card claim
  // 100vw and fetch the 480px file for a ~200px slot.
  const sizes = sizesProp ?? (described.srcSet ? '(max-width: 768px) 100vw, 50vw' : srcSet ? buildSizes(widths) : undefined);

  return (
    <div ref={ref} className={cn('relative overflow-hidden', aspectRatio, className)}>
      {placeholder && !loaded && !priority && (
        <div className="absolute inset-0 bg-photo animate-pulse" aria-hidden="true" />
      )}
      <img
        ref={imgRef}
        src={optimizedSrc(normalizedSrc)}
        srcSet={srcSet}
        sizes={sizes}
        width={described.width}
        height={described.height}
        alt={alt}
        loading={effectiveLoading}
        decoding={effectiveDecoding as 'sync' | 'async' | 'auto'}
        // @ts-expect-error — fetchpriority is valid HTML but not yet in React types
        fetchpriority={priority ? 'high' : undefined}
        onLoad={() => setLoaded(true)}
        onError={() => setError(true)}
        className={cn(
          'h-full w-full',
          fit === 'contain' ? 'object-contain' : 'object-cover',
          priority ? '' : loaded ? 'opacity-100' : 'opacity-0',
          !priority && 'transition-opacity duration-200',
        )}
        {...rest}
      />
    </div>
  );
});

OptimizedImage.displayName = 'OptimizedImage';

export default OptimizedImage;
