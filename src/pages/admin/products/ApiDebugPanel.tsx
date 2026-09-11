import { useState, useEffect, useCallback, useRef } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { Search, Plus, Edit2, Trash2, X, Video, Youtube, Film, Link, Play, Loader2, Upload, CheckSquare, Square, Palette, Ruler, Tag, Package, Bug, ChevronDown, ChevronUp, ImagePlus, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ImageUpload from '@/components/ui/image-upload';
import { getProducts, createProduct, updateProduct, deleteProduct, getCategories, uploadImage, getApiDebugLog, clearApiDebugLog, onDebugLogChange } from '@/services/api';
import type { ApiDebugEntry } from '@/services/api';
import { toast } from 'sonner';
import type { Product, ProductMedia, ProductVariant, ProductAttribute } from '@/types';

export default function ApiDebugPanel() {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<ApiDebugEntry[]>(getApiDebugLog());
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    return onDebugLogChange(() => setEntries([...getApiDebugLog()]));
  }, []);

  const productEntries = entries.filter(e => e.url.includes('products.php'));

  if (productEntries.length === 0 && !open) return null;

  return (
    <div className="border border-border rounded-xl overflow-hidden bg-card">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-4 py-2.5 text-sm font-medium bg-muted/50 hover:bg-muted transition-colors"
      >
        <div className="flex items-center gap-2">
          <Bug className="w-4 h-4 text-primary" />
          <span>API Debug Log</span>
        </div>
        <div className="flex items-center gap-2 text-muted-foreground text-xs">
          <span>{productEntries.length} requests</span>
          {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </div>
      </button>
      {open && (
        <div className="p-3 space-y-2 max-h-[400px] overflow-y-auto">
          <div className="flex justify-end">
            <Button variant="ghost" size="sm" onClick={() => { clearApiDebugLog(); setEntries([]); }} className="h-6 text-xs">
              Clear Log
            </Button>
          </div>
          {productEntries.map(entry => (
            <div
              key={entry.id}
              className={`border rounded-lg overflow-hidden text-xs ${
                entry.error ? 'border-destructive/30 bg-destructive/5' :
                entry.status && entry.status >= 200 && entry.status < 300 ? 'border-green-200 bg-green-50/50 dark:border-green-800 dark:bg-green-950/20' : 'border-border'
              }`}
            >
              <button
                onClick={() => setExpandedId(expandedId === entry.id ? null : entry.id)}
                className="w-full flex items-center gap-2 px-3 py-2 text-left"
              >
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                  !entry.status ? 'bg-muted text-muted-foreground' :
                  entry.status >= 200 && entry.status < 300 ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
                  entry.status >= 400 ? 'bg-destructive/20 text-destructive' : 'bg-muted text-muted-foreground'
                }`}>
                  {entry.status || 'ERR'}
                </span>
                <span className="text-muted-foreground truncate flex-1">{entry.url.replace('/api/', '')}</span>
                <span className="text-muted-foreground">{entry.duration}ms</span>
                <span className="text-muted-foreground">{new Date(entry.timestamp).toLocaleTimeString()}</span>
              </button>

              {expandedId === entry.id && (
                <div className="px-3 pb-3 space-y-2 border-t border-border">
                  {entry.error && (
                    <div className="mt-2 p-2 rounded bg-destructive/10 text-destructive font-medium break-all">
                      ❌ {entry.error}
                    </div>
                  )}
                  {!!entry.requestBody && (
                    <div>
                      <p className="font-semibold text-muted-foreground mt-2 mb-1">Request Body:</p>
                      <pre className="bg-muted p-2 rounded overflow-x-auto max-h-40 text-[11px]">
                        {JSON.stringify(entry.requestBody, null, 2)}
                      </pre>
                    </div>
                  )}
                  <div>
                    <p className="font-semibold text-muted-foreground mt-2 mb-1">Response:</p>
                    <pre className="bg-muted p-2 rounded overflow-x-auto max-h-40 text-[11px]">
                      {typeof entry.responseBody === 'string' ? entry.responseBody : JSON.stringify(entry.responseBody, null, 2)}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

