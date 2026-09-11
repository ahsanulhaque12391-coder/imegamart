import { useState, useRef, useEffect, forwardRef, type ImgHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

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
}

const FALLBACK_IMAGE_SRC = '/placeholder.svg';

/** Check if src is a base64 data URI */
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
  if (!src) return FALLBACK_IMAGE_SRC;
  if (isDataUri(src) || !src.includes('unsplash.com')) return src;
  const url = src.replace(/[?&]w=\d+/g, '');
  const sep = url.includes('?') ? '&' : '?';
  const w = width || 800;
  return `${url}${sep}w=${w}&q=80&auto=format`;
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
  ...rest
}, ref) => {
  const normalizedSrc = typeof src === 'string' && src.trim().length > 0 ? src.trim() : FALLBACK_IMAGE_SRC;
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  // Priority images: eager load, no lazy, no fade delay
  const effectiveLoading = priority ? 'eager' : (loading ?? 'lazy');
  const effectiveDecoding = priority ? 'sync' : (decoding ?? 'async');

  useEffect(() => {
    setLoaded(false);
    setError(false);

    // Check if already loaded (cached / complete)
    const checkComplete = () => {
      if (imgRef.current?.complete && imgRef.current?.naturalWidth > 0) {
        setLoaded(true);
      }
    };
    checkComplete();
    // Fallback: some browsers (Brave, Firefox strict) may not fire onLoad reliably
    const timer = setTimeout(() => {
      checkComplete();
      // If still not loaded after 3s, show image anyway to avoid blank
      if (!imgRef.current?.complete) setLoaded(true);
    }, 3000);
    return () => clearTimeout(timer);
  }, [normalizedSrc]);

  const srcSet = buildSrcSet(normalizedSrc, widths);
  const sizes = srcSet ? buildSizes(widths) : undefined;
  const optimSrc = optimizedSrc(normalizedSrc);

  if (error) {
    return (
      <div ref={ref} className={cn('relative overflow-hidden bg-secondary flex items-center justify-center', aspectRatio, className)}>
        <img
          src={FALLBACK_IMAGE_SRC}
          alt={alt}
          className="w-full h-full object-contain opacity-60"
        />
      </div>
    );
  }

  return (
    <div ref={ref} className={cn('relative overflow-hidden', aspectRatio, className)}>
      {placeholder && !loaded && !priority && (
        <div className="absolute inset-0 bg-secondary animate-pulse" />
      )}
      <img
        ref={imgRef}
        src={optimSrc}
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
          'w-full h-full object-cover',
          priority
            ? '' // No fade for priority images
            : loaded ? 'opacity-100' : 'opacity-0',
          !priority && 'transition-opacity duration-200',
        )}
        {...rest}
      />
    </div>
  );
});

OptimizedImage.displayName = 'OptimizedImage';

export default OptimizedImage;
