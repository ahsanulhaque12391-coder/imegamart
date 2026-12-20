import { useSiteSettings } from '@/lib/siteSettings';
import { SITE_ORIGIN } from '@/lib/siteOrigin';

/** Resolve an asset URL (relative or absolute) to an absolute share-safe URL. */
export function resolveShareImage(url: string | undefined, origin: string = SITE_ORIGIN): string {
  const fallback = `${origin}/brand/og-image-v2.png`;
  if (!url) return fallback;
  const trimmed = url.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return fallback;
  // Legacy logo paths are the OLD logo — never use them as share image.
  if (/^\/(logo|logo-mark)\.(png|webp)$/.test(trimmed)) return fallback;
  return `${origin}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

/** Reactive hook returning the absolute share image URL from site settings. */
export function useShareImage(): string {
  const { logoUrl } = useSiteSettings();
  return resolveShareImage(logoUrl);
}
