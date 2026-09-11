import { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Search, X, TrendingUp } from 'lucide-react';
import { useProducts } from '@/hooks/useProducts';
import OptimizedImage from '@/components/ui/optimized-image';
import { trackSearch } from '@/lib/pixelEvents';
import type { Product } from '@/types';

interface InstantSearchProps {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onClose: () => void;
  inputId: string;
  placeholder: string;
  autoFocus?: boolean;
  className?: string;
}

export default function InstantSearch({ value, onChange, onSubmit, onClose, inputId, placeholder, autoFocus, className }: InstantSearchProps) {
  const { data: allProducts = [] } = useProducts();
  const [showDropdown, setShowDropdown] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const query = value.trim().toLowerCase();
  const results: Product[] = query.length >= 2
    ? allProducts.filter(p =>
        p.name.toLowerCase().includes(query) ||
        p.category?.toLowerCase().includes(query)
      ).slice(0, 6)
    : [];

  const trending = allProducts
    .filter(p => p.isTrending || p.isFeatured)
    .slice(0, 4);

  useEffect(() => {
    setShowDropdown(value.length >= 1);
  }, [value]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleSelect = useCallback(() => {
    setShowDropdown(false);
    onChange('');
    onClose();
  }, [onChange, onClose]);

  const searchDebounce = useRef<ReturnType<typeof setTimeout>>();

  // Fire Search tracking event (debounced)
  useEffect(() => {
    if (query.length >= 2) {
      clearTimeout(searchDebounce.current);
      searchDebounce.current = setTimeout(() => {
        trackSearch(query);
      }, 800);
    }
    return () => clearTimeout(searchDebounce.current);
  }, [query]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (value.trim()) {
      trackSearch(value.trim());
      setShowDropdown(false);
      onSubmit();
    }
  };

  return (
    <div ref={wrapperRef} className={`relative ${className || ''}`}>
      <form onSubmit={handleSubmit} role="search">
        <div className="relative group">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/60 group-focus-within:text-primary transition-colors duration-300" />
          <input
            id={inputId}
            type="search"
            value={value}
            onChange={e => onChange(e.target.value)}
            onFocus={() => value.length >= 1 && setShowDropdown(true)}
            placeholder={placeholder}
            autoFocus={autoFocus}
            className="w-full pl-11 pr-10 py-2.5 text-[13px] border border-border/30 rounded-full bg-secondary/20 focus:bg-background focus:outline-none focus:ring-2 focus:ring-primary/10 focus:border-primary/20 transition-all duration-300"
            autoComplete="off"
          />
          {value && (
            <button type="button" onClick={() => { onChange(''); setShowDropdown(false); }} className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-secondary/50 transition-colors">
              <X className="w-3.5 h-3.5 text-muted-foreground/60" />
            </button>
          )}
        </div>
      </form>

      {showDropdown && (
        <div className="absolute top-full left-0 right-0 mt-2 bg-background/95 backdrop-blur-2xl border border-border/20 rounded-2xl shadow-[0_20px_60px_-15px_hsl(0_0%_0%/0.12)] overflow-hidden z-50 animate-fade-in">
          {query.length >= 2 && results.length > 0 ? (
            <div className="p-2 max-h-[60vh] overflow-y-auto">
              {results.map(p => (
                <Link
                  key={p.id}
                  to={`/product/${p.slug}`}
                  onClick={handleSelect}
                  className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-secondary/50 transition-colors duration-200"
                >
                  <div className="w-12 h-12 rounded-xl overflow-hidden bg-secondary/20 shrink-0">
                    <OptimizedImage src={p.images[0]} alt={p.name} widths={[80]} className="w-full h-full" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium line-clamp-1">{p.name}</p>
                    <p className="text-xs text-muted-foreground/60">{p.category}</p>
                  </div>
                  <span className="text-sm font-bold text-primary shrink-0">৳{p.price.toLocaleString()}</span>
                </Link>
              ))}
            </div>
          ) : query.length >= 2 && results.length === 0 ? (
            <div className="p-6 text-center">
              <p className="text-sm text-muted-foreground/60">কোনো পণ্য পাওয়া যায়নি</p>
            </div>
          ) : trending.length > 0 ? (
            <div className="p-3">
              <div className="flex items-center gap-1.5 px-2 mb-2">
                <TrendingUp className="w-3.5 h-3.5 text-primary/60" />
                <span className="text-[10px] font-semibold text-muted-foreground/50 uppercase tracking-[0.15em]">ট্রেন্ডিং</span>
              </div>
              {trending.map(p => (
                <Link
                  key={p.id}
                  to={`/product/${p.slug}`}
                  onClick={handleSelect}
                  className="flex items-center gap-3 p-2 rounded-xl hover:bg-secondary/50 transition-colors duration-200"
                >
                  <div className="w-10 h-10 rounded-lg overflow-hidden bg-secondary/20 shrink-0">
                    <OptimizedImage src={p.images[0]} alt={p.name} widths={[60]} className="w-full h-full" />
                  </div>
                  <p className="text-sm line-clamp-1 flex-1">{p.name}</p>
                  <span className="text-xs font-bold text-primary">৳{p.price.toLocaleString()}</span>
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
