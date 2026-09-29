import { Film, Play, Video } from 'lucide-react';
import type { ProductMedia } from '@/types';
import { mediaThumbnailUrl } from "./mediaHelpers";
import { safeImageFileUrl } from '@/lib/productMedia';

export default function MediaThumbnail({ media }: { media: ProductMedia }) {
  if (media.type === 'youtube') {
    const thumb = mediaThumbnailUrl(media);
    return (
      <div className="relative w-full h-full bg-secondary rounded overflow-hidden">
        {thumb && <img src={thumb} alt="YouTube" className="w-full h-full object-cover" />}
        <div className="absolute inset-0 flex items-center justify-center bg-foreground/20">
          <Play className="w-4 h-4 text-background fill-background" aria-hidden="true" />
        </div>
        <span className="absolute top-0.5 left-0.5 bg-destructive text-destructive-foreground text-[8px] px-1 rounded">
          {media.format === 'short' ? 'Short' : 'YT'}
        </span>
      </div>
    );
  }
  if (media.type === 'vimeo') {
    return (
      <div className="relative w-full h-full bg-secondary rounded flex items-center justify-center">
        <Film className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
        <span className="absolute top-0.5 left-0.5 bg-blue-600 text-background text-[8px] px-1 rounded">VM</span>
      </div>
    );
  }
  if (media.type === 'mp4') {
    const thumb = safeImageFileUrl(media.thumbnail ?? '');
    return (
      <div className="relative w-full h-full bg-secondary rounded overflow-hidden">
        {thumb ? (
          <img src={thumb} alt="MP4" className="w-full h-full object-cover" />
        ) : (
          <div className="flex items-center justify-center h-full"><Video className="w-4 h-4 text-muted-foreground" aria-hidden="true" /></div>
        )}
        <span className="absolute top-0.5 left-0.5 bg-emerald-600 text-background text-[8px] px-1 rounded">MP4</span>
      </div>
    );
  }
  return null;
}
