import { useState, useEffect, useCallback, useRef } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { Search, Plus, Edit2, Trash2, X, Video, Youtube, Film, Link, Play, Loader2, Upload, CheckSquare, Square, Palette, Ruler, Tag, Package, Bug, ChevronDown, ChevronUp, ImagePlus, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ImageUpload from '@/components/ui/image-upload';
import { getProducts, createProduct, updateProduct, deleteProduct, getCategories, uploadImage, getApiDebugLog, clearApiDebugLog, onDebugLogChange } from '@/services/api';
import type { ApiDebugEntry } from '@/services/api';
import { toast } from 'sonner';
import type { Product, ProductMedia, ProductVariant, ProductAttribute } from '@/types';

export default function AttributeEditor({ attributes, onChange }: { attributes: ProductAttribute[]; onChange: (a: ProductAttribute[]) => void }) {
  const addAttribute = () => {
    onChange([...attributes, { name: '', value: '' }]);
  };
  const updateAttr = (idx: number, field: 'name' | 'value', value: string) => {
    const updated = attributes.map((a, i) => i === idx ? { ...a, [field]: value } : a);
    onChange(updated);
  };
  const removeAttr = (idx: number) => onChange(attributes.filter((_, i) => i !== idx));

  const commonNames = ['Brand', 'Material', 'Weight', 'Dimensions', 'Color', 'Warranty', 'Origin', 'Model'];

  return (
    <div className="border rounded-xl p-4 space-y-3 bg-secondary/20">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Tag className="w-4 h-4 text-primary" />
          <span className="text-sm font-medium">Attributes</span>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={addAttribute} className="h-7 text-xs gap-1">
          <Plus className="w-3 h-3" /> Add Attribute
        </Button>
      </div>
      {attributes.length === 0 && (
        <p className="text-xs text-muted-foreground py-2">No attributes. Add brand, material, weight etc.</p>
      )}
      {attributes.length === 0 && (
        <div className="flex flex-wrap gap-1.5">
          {commonNames.map(n => (
            <button key={n} type="button" onClick={() => onChange([...attributes, { name: n, value: '' }])}
              className="px-2.5 py-1 text-[10px] font-medium border rounded-lg hover:bg-secondary transition-colors">
              + {n}
            </button>
          ))}
        </div>
      )}
      {attributes.map((a, i) => (
        <div key={i} className="flex items-center gap-2">
          <input value={a.name} onChange={e => updateAttr(i, 'name', e.target.value)} placeholder="Attribute name"
            list="common-attrs"
            className="flex-1 px-2.5 py-2 text-xs border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary" />
          <input value={a.value} onChange={e => updateAttr(i, 'value', e.target.value)} placeholder="Value"
            className="flex-1 px-2.5 py-2 text-xs border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary" />
          <button onClick={() => removeAttr(i)} className="p-1.5 rounded-lg hover:bg-destructive/10 text-destructive transition-colors shrink-0">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
      <datalist id="common-attrs">
        {commonNames.map(n => <option key={n} value={n} />)}
      </datalist>
    </div>
  );
}

