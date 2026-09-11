import { useState, useEffect, useCallback, useRef } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { Search, Plus, Edit2, Trash2, X, Video, Youtube, Film, Link, Play, Loader2, Upload, CheckSquare, Square, Palette, Ruler, Tag, Package, Bug, ChevronDown, ChevronUp, ImagePlus, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ImageUpload from '@/components/ui/image-upload';
import { getProducts, createProduct, updateProduct, deleteProduct, getCategories, uploadImage, getApiDebugLog, clearApiDebugLog, onDebugLogChange } from '@/services/api';
import type { ApiDebugEntry } from '@/services/api';
import { toast } from 'sonner';
import type { Product, ProductMedia, ProductVariant, ProductAttribute } from '@/types';

export default function SpecEditor({ specs, onChange }: { specs: { key: string; value: string }[]; onChange: (s: { key: string; value: string }[]) => void }) {
  const addSpec = () => onChange([...specs, { key: '', value: '' }]);
  const updateSpec = (idx: number, field: 'key' | 'value', value: string) => {
    const updated = specs.map((s, i) => i === idx ? { ...s, [field]: value } : s);
    onChange(updated);
  };
  const removeSpec = (idx: number) => onChange(specs.filter((_, i) => i !== idx));

  return (
    <div className="border rounded-xl p-4 space-y-3 bg-secondary/20">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Ruler className="w-4 h-4 text-primary" />
          <span className="text-sm font-medium">Specifications</span>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={addSpec} className="h-7 text-xs gap-1">
          <Plus className="w-3 h-3" /> Add Spec
        </Button>
      </div>
      {specs.map((s, i) => (
        <div key={i} className="flex items-center gap-2">
          <input value={s.key} onChange={e => updateSpec(i, 'key', e.target.value)} placeholder="Spec name"
            className="flex-1 px-2.5 py-2 text-xs border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary" />
          <input value={s.value} onChange={e => updateSpec(i, 'value', e.target.value)} placeholder="Value"
            className="flex-1 px-2.5 py-2 text-xs border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary" />
          <button onClick={() => removeSpec(i)} className="p-1.5 rounded-lg hover:bg-destructive/10 text-destructive transition-colors shrink-0">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

/** Raw product row (snake_case backend fields); Product is assignable to this. */
