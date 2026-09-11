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

function buildSrcSet(src: string, widths: number[]): string | undefined {
  if (!src || isDataUri(src) || !src.includes('unsplash.com')) return undefined;
  const base = src.replace(/[?&]w=\d+/g, '');
  const separator = base.includes('?') ? '&' : '?';
  return widths
    .map(w => `${base}${separator}w=${w}&q=75&auto=format ${w}w`)
    .join(', ');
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
  const url = src.replace(/[?&]w=\d+/g, '');
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}w=${width || 800}&q=80&auto=format`;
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
        className={cn('relative flex flex-col items-center justify-center gap-1.5 overflow-hidden bg-secondary text-muted-foreground', aspectRatio, className)}
      >
        <ImageOff className="h-6 w-6 opacity-70" aria-hidden="true" />
        {fallbackLabel && <span className="px-2 text-center text-xs font-medium">{noImageText}</span>}
      </div>
    );
  }

  const srcSet = buildSrcSet(normalizedSrc, widths);
  const sizes = srcSet ? buildSizes(widths) : undefined;

  return (
    <div ref={ref} className={cn('relative overflow-hidden', aspectRatio, className)}>
      {placeholder && !loaded && !priority && (
        <div className="absolute inset-0 bg-secondary animate-pulse" aria-hidden="true" />
      )}
      <img
        ref={imgRef}
        src={optimizedSrc(normalizedSrc)}
        srcSet={srcSet}
        sizes={sizes}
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
