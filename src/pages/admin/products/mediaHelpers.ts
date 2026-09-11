import type { ProductMedia } from "@/types";
import { uploadImage } from "@/services/api";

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

export function detectMediaType(url: string): ProductMedia['type'] {
  if (/youtube\.com|youtu\.be/i.test(url)) return 'youtube';
  if (/vimeo\.com/i.test(url)) return 'vimeo';
  if (/\.mp4(\?|$)/i.test(url)) return 'mp4';
  return 'image';
}

export function getYouTubeId(url: string): string | null {
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([a-zA-Z0-9_-]{11})/);
  return m?.[1] ?? null;
}

export function getVimeoId(url: string): string | null {
  const m = url.match(/vimeo\.com\/(\d+)/);
  return m?.[1] ?? null;
}

