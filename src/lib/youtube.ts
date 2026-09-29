/**
 * YouTube links for product videos.
 *
 * Input is parsed with the URL parser against an explicit host allowlist and
 * the video ID is validated. Every embed, thumbnail and watch URL is then built
 * here from that ID alone, so no administrator-supplied URL or HTML is ever
 * rendered. Mirrors productMediaYouTube() in public/api/utils/product_media.php,
 * which is the authority on what gets stored.
 */

export const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/** Privacy-enhanced embed host; the IFrame API is told to use it. */
export const YOUTUBE_EMBED_HOST = 'https://www.youtube-nocookie.com';

const WATCH_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']);
const NOCOOKIE_HOSTS = new Set(['youtube-nocookie.com', 'www.youtube-nocookie.com']);

/**
 * Whitespace, quotes, angle brackets and backslashes never appear in a real
 * share link. Rejecting them up front also avoids parser differentials (a
 * browser reads `\` as `/`; PHP's parse_url does not).
 */
const UNSAFE_CHARS = /[\s<>"'\\]/;

export type YouTubeFormat = 'video' | 'short';

export interface YouTubeRef {
  id: string;
  /** Shorts are portrait and get a portrait player. */
  format: YouTubeFormat;
}

/** Parse a URL a person pasted; scheme-less links like "youtu.be/ID" are accepted. */
export function parseUrlLoosely(input: string): URL | null {
  const raw = (input ?? '').trim();
  if (!raw || raw.length > 2048 || UNSAFE_CHARS.test(raw)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  return url;
}

/**
 * The video a YouTube link identifies, or null. Supported: watch?v=, youtu.be,
 * Shorts, embed (including youtube-nocookie) and live URLs, on the official
 * hosts only.
 */
export function parseYouTubeUrl(input: string): YouTubeRef | null {
  const url = parseUrlLoosely(input);
  if (!url) return null;

  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split('/').filter(Boolean);
  const isWatchHost = WATCH_HOSTS.has(host);
  let id: string | null = null;
  let format: YouTubeFormat = 'video';

  if (host === 'youtu.be') {
    id = segments.length === 1 ? segments[0] : null;
  } else if (isWatchHost || NOCOOKIE_HOSTS.has(host)) {
    const [first, second] = segments;
    if (isWatchHost && first === 'watch' && segments.length === 1) {
      id = url.searchParams.get('v');
    } else if (first === 'embed' && segments.length === 2) {
      id = second;
    } else if (isWatchHost && (first === 'shorts' || first === 'live' || first === 'v') && segments.length === 2) {
      id = second;
      if (first === 'shorts') format = 'short';
    }
  }

  return id && YOUTUBE_ID_RE.test(id) ? { id, format } : null;
}

export function youtubeWatchUrl(ref: YouTubeRef): string {
  return ref.format === 'short'
    ? `https://www.youtube.com/shorts/${ref.id}`
    : `https://www.youtube.com/watch?v=${ref.id}`;
}

export function youtubeThumbnailUrl(id: string): string {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}
