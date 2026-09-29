import type { ProductMedia } from "@/types";
import { uploadImage } from "@/services/api";
import { parseYouTubeUrl, youtubeThumbnailUrl, youtubeWatchUrl } from "@/lib/youtube";
import { parseVimeoId, safeVideoFileUrl, youtubeRefFromMedia } from "@/lib/productMedia";

/** Upload a blob to the server and return its URL. */
export async function serverUploadImage(blob: Blob, fileName: string): Promise<string> {
  try {
    const uploaded = await uploadImage(new File([blob], fileName, { type: blob.type || 'image/webp' }));
    return uploaded.url;
  } catch (err) {
    if (import.meta.env.DEV) console.warn('[serverUploadImage] Failed:', err);
    throw err;
  }
}

/**
 * Which kind of video a pasted link is, judged by a real URL parser and an
 * allowlist — 'image' means "not a supported video". A link that merely
 * contains "youtube.com" somewhere is not YouTube.
 */
export function detectMediaType(url: string): ProductMedia['type'] {
  if (parseYouTubeUrl(url)) return 'youtube';
  if (parseVimeoId(url)) return 'vimeo';
  if (safeVideoFileUrl(url)) return 'mp4';
  return 'image';
}

export function getYouTubeId(url: string): string | null {
  return parseYouTubeUrl(url)?.id ?? null;
}

export function getVimeoId(url: string): string | null {
  return parseVimeoId(url);
}

/** Canonical media item for a pasted link, or null with nothing to add. */
export function mediaFromUrl(input: string): ProductMedia | null {
  const yt = parseYouTubeUrl(input);
  if (yt) return { type: 'youtube', videoId: yt.id, format: yt.format, url: youtubeWatchUrl(yt) };
  const vimeoId = parseVimeoId(input);
  if (vimeoId) return { type: 'vimeo', url: `https://vimeo.com/${vimeoId}` };
  const file = safeVideoFileUrl(input);
  if (file) return { type: 'mp4', url: file };
  return null;
}

/** Identity used to stop the same video being added twice. */
export function mediaKey(item: ProductMedia): string {
  const yt = item.type === 'youtube' ? youtubeRefFromMedia(item) : null;
  return yt ? `youtube:${yt.id}` : `${item.type}:${item.url}`;
}

export function mediaThumbnailUrl(item: ProductMedia): string | undefined {
  const yt = item.type === 'youtube' ? youtubeRefFromMedia(item) : null;
  return yt ? youtubeThumbnailUrl(yt.id) : undefined;
}
