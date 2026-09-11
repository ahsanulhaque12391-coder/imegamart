import { useState, useEffect, useCallback, useRef } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { Search, Plus, Edit2, Trash2, X, Video, Youtube, Film, Link, Play, Loader2, Upload, CheckSquare, Square, Palette, Ruler, Tag, Package, Bug, ChevronDown, ChevronUp, ImagePlus, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ImageUpload from '@/components/ui/image-upload';
import { getProducts, createProduct, updateProduct, deleteProduct, getCategories, uploadImage, getApiDebugLog, clearApiDebugLog, onDebugLogChange } from '@/services/api';
import type { ApiDebugEntry } from '@/services/api';
import { toast } from 'sonner';
import type { Product, ProductMedia, ProductVariant, ProductAttribute } from '@/types';
import { detectMediaType, getYouTubeId, getVimeoId } from "./mediaHelpers";

export default function MediaThumbnail({ media }: { media: ProductMedia }) {
  if (media.type === 'youtube') {
    const id = getYouTubeId(media.url);
    return (
      <div className="relative w-full h-full bg-secondary rounded overflow-hidden">
        {id && <img src={`https://img.youtube.com/vi/${id}/mqdefault.jpg`} alt="YouTube" className="w-full h-full object-cover" />}
        <div className="absolute inset-0 flex items-center justify-center bg-foreground/20">
          <Play className="w-4 h-4 text-background fill-background" />
        </div>
        <span className="absolute top-0.5 left-0.5 bg-destructive text-destructive-foreground text-[8px] px-1 rounded">YT</span>
      </div>
    );
  }
  if (media.type === 'vimeo') {
    return (
      <div className="relative w-full h-full bg-secondary rounded flex items-center justify-center">
        <Film className="w-4 h-4 text-muted-foreground" />
        <span className="absolute top-0.5 left-0.5 bg-blue-600 text-background text-[8px] px-1 rounded">VM</span>
      </div>
    );
  }
  if (media.type === 'mp4') {
    return (
      <div className="relative w-full h-full bg-secondary rounded overflow-hidden">
        {media.thumbnail ? (
          <img src={media.thumbnail} alt="MP4" className="w-full h-full object-cover" />
        ) : (
          <div className="flex items-center justify-center h-full"><Video className="w-4 h-4 text-muted-foreground" /></div>
        )}
        <span className="absolute top-0.5 left-0.5 bg-emerald-600 text-background text-[8px] px-1 rounded">MP4</span>
      </div>
    );
  }
  return <img src={media.url} alt={media.alt || ''} className="w-full h-full object-cover rounded" />;
}

