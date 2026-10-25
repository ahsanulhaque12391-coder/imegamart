import { useState, useEffect, useCallback, useRef } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { Search, Plus, Edit2, Trash2, X, Video, Youtube, Film, Link, Play, Loader2, Upload, CheckSquare, Square, Palette, Ruler, Tag, Package, Bug, ChevronDown, ChevronUp, ImagePlus, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ImageUpload from '@/components/ui/image-upload';
import { getProducts, createProduct, updateProduct, deleteProduct, getCategories, uploadImage, getApiDebugLog, clearApiDebugLog, onDebugLogChange } from '@/services/api';
import type { ApiDebugEntry } from '@/services/api';
import { toast } from 'sonner';
import type { Product, ProductMedia, ProductVariant, ProductAttribute } from '@/types';
import { detectMediaType, getYouTubeId, getVimeoId, serverUploadImage } from "./mediaHelpers";

export default function VariantEditor({
  variants,
  onChange,
}: {
  variants: ProductVariant[];
  onChange: (v: ProductVariant[]) => void;
}) {
  const [uploadingIdx, setUploadingIdx] = useState<number | null>(null);

  const addVariant = () => {
    onChange([...variants, { id: crypto.randomUUID(), size: '', color: '', colorHex: '#000000', stock: 0, price: undefined, sku: '', image: '', images: [] }]);
  };
  // One onChange per edit: two back-to-back calls both map the SAME variants prop,
  // so the second silently discarded the first (images were lost, only image kept).
  const patchVariant = (idx: number, patch: Partial<ProductVariant>) => {
    onChange(variants.map((v, i) => i === idx ? { ...v, ...patch } : v));
  };
  const updateVariant = (idx: number, field: keyof ProductVariant, value: ProductVariant[keyof ProductVariant]) => patchVariant(idx, { [field]: value });
  // Rows saved by the old editor have image set and images empty.
  const imagesOf = (v: ProductVariant) => (v.images && v.images.length > 0 ? v.images : v.image ? [v.image] : []);
  const removeVariant = (idx: number) => onChange(variants.filter((_, i) => i !== idx));

  return (
    <div className="border rounded-xl p-4 space-y-3 bg-secondary/20">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-primary" />
          <span className="text-sm font-medium">Variants (Size / Color)</span>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={addVariant} className="h-7 text-xs gap-1">
          <Plus className="w-3 h-3" /> Add Variant
        </Button>
      </div>
      {variants.length === 0 && (
        <p className="text-xs text-muted-foreground py-2">No variants added. Add size/color combinations.</p>
      )}
      {variants.map((v, i) => (
        <div key={v.id} className="bg-card border rounded-lg p-3 space-y-2">
          <div className="grid grid-cols-6 gap-2 items-end">
            <div>
              <label className="text-[10px] text-muted-foreground mb-1 block">Size</label>
              <input value={v.size || ''} onChange={e => updateVariant(i, 'size', e.target.value)} placeholder="XL, L, M..."
                className="w-full px-2.5 py-1.5 text-xs border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
            <div>
              <label className="text-[10px] text-muted-foreground mb-1 block">Color</label>
              <input value={v.color || ''} onChange={e => updateVariant(i, 'color', e.target.value)} placeholder="Red, Blue..."
                className="w-full px-2.5 py-1.5 text-xs border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
            <div>
              <label className="text-[10px] text-muted-foreground mb-1 block">Hex</label>
              <div className="flex items-center gap-1.5">
                <input type="color" value={v.colorHex || '#000000'} onChange={e => updateVariant(i, 'colorHex', e.target.value)}
                  className="w-7 h-7 rounded border cursor-pointer p-0" />
                <span className="text-[10px] text-muted-foreground">{v.colorHex}</span>
              </div>
            </div>
            <div>
              <label className="text-[10px] text-muted-foreground mb-1 block">Price (৳)</label>
              <input type="number" value={v.price ?? ''} onChange={e => updateVariant(i, 'price', e.target.value ? Number(e.target.value) : undefined)} placeholder="Optional"
                className="w-full px-2.5 py-1.5 text-xs border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
            <div>
              <label className="text-[10px] text-muted-foreground mb-1 block">Stock</label>
              <input type="number" value={v.stock} onChange={e => updateVariant(i, 'stock', Number(e.target.value) || 0)}
                className="w-full px-2.5 py-1.5 text-xs border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
            <div className="flex justify-end">
              <button onClick={() => removeVariant(i)} className="p-1.5 rounded-lg hover:bg-destructive/10 text-destructive transition-colors">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="space-y-2 pt-1 border-t border-border/50">
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-muted-foreground font-medium">Variant Images ({imagesOf(v).length})</span>
              {uploadingIdx === i && <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />}
            </div>

            {imagesOf(v).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {imagesOf(v).map((img, imgIdx) => (
                  <div key={imgIdx} className="relative group w-12 h-14 rounded-lg overflow-hidden border bg-secondary">
                    <img src={img} alt="" className="w-full h-full object-cover" />
                    {imgIdx === 0 && (
                      <span className="absolute top-0 left-0 bg-primary text-primary-foreground text-[6px] font-bold px-0.5 rounded-br">1st</span>
                    )}
                    <button onClick={() => {
                      const newImages = imagesOf(v).filter((_, ii) => ii !== imgIdx);
                      patchVariant(i, { images: newImages, image: newImages[0] || '' });
                    }}
                      className="absolute top-0 right-0 w-4 h-4 bg-destructive text-destructive-foreground rounded-bl flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <ImageUpload
              compact
              value=""
              label={`${imagesOf(v).length === 0 ? 'Add image' : 'More images'}`}
              onUpload={async (result) => {
                setUploadingIdx(i);
                try {
                  const url = await serverUploadImage(result.blob, result.fileName);
                  const newImages = [...imagesOf(v), url];
                  patchVariant(i, { images: newImages, image: newImages[0] });
                } catch {
                  toast.error('Variant image upload failed');
                }
                setUploadingIdx(null);
              }}
              onClear={() => {}}
              optimizeOptions={{ maxWidth: 800, maxHeight: 1000, fitMode: "contain", maxSizeMB: 0.5, quality: 0.85 }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

