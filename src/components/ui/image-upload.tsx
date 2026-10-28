import { useState, useRef, type ChangeEvent } from 'react';
import { Upload, X, CheckCircle2, Loader2 } from 'lucide-react';
import { optimizeImage, formatFileSize, type OptimizeOptions } from '@/lib/imageOptimizer';
import { cn } from '@/lib/utils';

interface ImageUploadProps {
  /** Called with the optimized data URL when upload completes */
  onUpload: (result: { url: string; dataUrl: string; blob: Blob; fileName: string }) => void | Promise<void>;
  /** Current image URL (for preview) */
  value?: string;
  /** Clear the current image */
  onClear?: () => void;
  /** Optimization options override */
  optimizeOptions?: OptimizeOptions;
  /** Accepted file types */
  accept?: string;
  /** Label */
  label?: string;
  /** Extra guidance line under the format note, e.g. the square-photo rule for products. */
  hint?: string;
  /** CSS class */
  className?: string;
  /** Compact style */
  compact?: boolean;
}

export default function ImageUpload({
  onUpload,
  value,
  onClear,
  optimizeOptions,
  accept = 'image/jpeg,image/png,image/webp',
  label = 'Upload image',
  hint,
  className,
  compact = false,
}: ImageUploadProps) {
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState<{ original: number; optimized: number } | null>(null);
  const [error, setError] = useState<string>();
  const inputRef = useRef<HTMLInputElement>(null);

  const handleChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLoading(true);
    setError(undefined);
    setStats(null);

    try {
      const result = await optimizeImage(file, optimizeOptions);
      setStats({ original: result.originalSize, optimized: result.optimizedSize });
      await onUpload({ url: result.dataUrl, dataUrl: result.dataUrl, blob: result.blob, fileName: result.fileName });
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Could not upload the image');
      console.error('Image optimize error:', err);
    } finally {
      setLoading(false);
      // Reset input so same file can be re-selected
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const savedPercent = stats
    ? Math.round(((stats.original - stats.optimized) / stats.original) * 100)
    : 0;

  if (compact) {
    return (
      <div className={cn('space-y-2', className)}>
        <div className="flex items-center gap-2">
          {value && (
            <div className="relative w-12 h-12 rounded-lg overflow-hidden border bg-secondary shrink-0">
              <img src={value} alt="" className="w-full h-full object-cover" />
              {onClear && (
                <button type="button" onClick={onClear} aria-label="Remove image" className="absolute -top-1.5 -right-1.5 w-6 h-6 bg-destructive text-destructive-foreground rounded-full flex items-center justify-center">
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-lg hover:bg-secondary transition-colors disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            {loading ? 'Optimising...' : label}
          </button>
        </div>
        {stats && (
          <p className="text-[10px] text-muted-foreground flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3 text-green-500" />
            {formatFileSize(stats.original)} → {formatFileSize(stats.optimized)}
            <span className="text-green-600 font-medium">({savedPercent >= 0 ? '-' : '+'}{Math.abs(savedPercent)}%)</span>
          </p>
        )}
        {error && <p className="text-[10px] text-destructive">{error}</p>}
        <input ref={inputRef} type="file" accept={accept} onChange={handleChange} className="hidden" />
      </div>
    );
  }

  return (
    <div className={cn('space-y-3', className)}>
      <div
        onClick={() => !loading && inputRef.current?.click()}
        className={cn(
          'relative border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors',
          'hover:border-primary/50 hover:bg-primary/5',
          loading && 'opacity-60 pointer-events-none',
          value && 'border-solid border-primary/20'
        )}
      >
        {value ? (
          <div className="space-y-3">
            <div className="relative w-full max-w-[200px] mx-auto aspect-square rounded-lg overflow-hidden bg-secondary">
              <img src={value} alt="" className="w-full h-full object-cover" />
              {onClear && (
                <button
                  onClick={(e) => { e.stopPropagation(); onClear(); setStats(null); }}
                  className="absolute top-1 right-1 w-6 h-6 bg-destructive text-destructive-foreground rounded-full flex items-center justify-center shadow-sm"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">Click to upload a new image</p>
          </div>
        ) : (
          <div className="space-y-2">
            {loading ? (
              <Loader2 className="w-8 h-8 mx-auto text-primary animate-spin" />
            ) : (
              <Upload className="w-8 h-8 mx-auto text-muted-foreground" />
            )}
            <p className="text-sm font-medium">{loading ? 'Optimising...' : label}</p>
            <p className="text-[10px] text-muted-foreground">
              JPG, PNG — converted to WebP and compressed automatically
            </p>
            {hint && <p className="text-[10px] font-medium text-foreground/80">{hint}</p>}
          </div>
        )}
      </div>

      {stats && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-green-50 dark:bg-green-950/30 text-xs">
          <CheckCircle2 className="w-4 h-4 text-green-500 shrink-0" />
          <span>
            <span className="font-medium">Optimised!</span>{' '}
            {formatFileSize(stats.original)} → {formatFileSize(stats.optimized)}{' '}
            <span className="text-green-600 dark:text-green-400 font-semibold">({Math.abs(savedPercent)}% {savedPercent >= 0 ? 'smaller' : 'bigger'})</span>
          </span>
        </div>
      )}

      {error && (
        <p className="text-xs text-destructive px-1">{error}</p>
      )}

      <input ref={inputRef} type="file" accept={accept} onChange={handleChange} className="hidden" />
    </div>
  );
}
