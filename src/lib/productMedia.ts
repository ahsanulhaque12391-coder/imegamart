/**
 * Turns stored product media into things the gallery may render. Anything that
 * fails validation is dropped rather than rendered, so a bad or legacy row can
 * never reach an iframe or <video>. Mirrors public/api/utils/product_media.php.
 */
import type { ProductMedia } from '@/types';
import { parseUrlLoosely, parseYouTubeUrl, YOUTUBE_ID_RE, type YouTubeRef } from '@/lib/youtube';

const UNSAFE_CHARS = /[\s<>"'\\]/;
const VIMEO_HOSTS = new Set(['vimeo.com', 'www.vimeo.com', 'player.vimeo.com']);

export function parseVimeoId(input: string): string | null {
  const url = parseUrlLoosely(input);
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  if (!VIMEO_HOSTS.has(host)) return null;
  const segments = url.pathname.split('/').filter(Boolean);
  const id = host === 'player.vimeo.com'
    ? (segments[0] === 'video' && segments.length === 2 ? segments[1] : null)
    : (segments.length === 1 ? segments[0] : null);
  return id && /^\d{1,12}$/.test(id) ? id : null;
}

/** An uploaded (site-relative) or HTTPS file with the given extensions; else null. */
function safeFileUrl(input: string, extensions: RegExp): string | null {
  const raw = (input ?? '').trim();
  if (!raw || raw.length > 2048 || UNSAFE_CHARS.test(raw) || raw.includes('..')) return null;
  if (/^https:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      if (url.username || url.password) return null;
      return extensions.test(url.pathname) ? url.href : null;
    } catch {
      return null;
    }
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('//')) return null;
  const path = raw.startsWith('/') ? raw : `/${raw}`;
  return /^\/[A-Za-z0-9._~%/-]+$/.test(path) && extensions.test(path) ? path : null;
}

export function safeVideoFileUrl(input: string): string | null {
  return safeFileUrl(input, /\.(mp4|webm)$/i);
}

export function safeImageFileUrl(input: string): string | null {
  return safeFileUrl(input, /\.(jpe?g|png|webp|avif|gif)$/i);
}

export function youtubeRefFromMedia(item: Partial<ProductMedia>): YouTubeRef | null {
  if (typeof item.videoId === 'string' && YOUTUBE_ID_RE.test(item.videoId)) {
    return { id: item.videoId, format: item.format === 'short' ? 'short' : 'video' };
  }
  return typeof item.url === 'string' ? parseYouTubeUrl(item.url) : null;
}

export type GalleryVideo =
  | { kind: 'youtube'; key: string; video: YouTubeRef }
  | { kind: 'vimeo'; key: string; vimeoId: string }
  | { kind: 'file'; key: string; url: string; thumbnail?: string };

export function toGalleryVideos(media: unknown): GalleryVideo[] {
  if (!Array.isArray(media)) return [];
  const out: GalleryVideo[] = [];
  media.forEach((raw, i) => {
    if (!raw || typeof raw !== 'object') return;
    const item = raw as Partial<ProductMedia>;
    if (item.type === 'youtube') {
      const video = youtubeRefFromMedia(item);
      if (video) out.push({ kind: 'youtube', key: `yt-${video.id}-${i}`, video });
    } else if (item.type === 'vimeo') {
      const vimeoId = parseVimeoId(item.url ?? '');
      if (vimeoId) out.push({ kind: 'vimeo', key: `vimeo-${vimeoId}-${i}`, vimeoId });
    } else if (item.type === 'mp4') {
      const url = safeVideoFileUrl(item.url ?? '');
      if (url) out.push({ kind: 'file', key: `file-${i}`, url, thumbnail: safeImageFileUrl(item.thumbnail ?? '') ?? undefined });
    }
  });
  return out;
}
