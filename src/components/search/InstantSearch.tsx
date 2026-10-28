import { useState, useEffect, useRef, useCallback, useId } from 'react';
import { Link } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { useProducts } from '@/hooks/useProducts';
import OptimizedImage from '@/components/ui/optimized-image';
import { trackSearch } from '@/lib/pixelEvents';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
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
  const { data: allProducts = [], isPending: productsPending, isError: productsError } = useProducts();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const { t } = useI18n();
  const fmt = useFormat();

  const query = value.trim().toLowerCase();
  const results: Product[] = query.length >= 2
    ? allProducts.filter((p) =>
        p.name.toLowerCase().includes(query) ||
        p.category?.toLowerCase().includes(query) ||
        p.tags.some((tag) => tag.toLowerCase().includes(query)),
      ).slice(0, 6)
    : [];
  const trending = allProducts.filter((p) => p.isTrending).slice(0, 4);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleSelect = useCallback(() => {
    setOpen(false);
    onChange('');
    onClose();
  }, [onChange, onClose]);

  // Search analytics (debounced, unchanged behaviour)
  const searchDebounce = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    if (query.length >= 2) {
      clearTimeout(searchDebounce.current);
      searchDebounce.current = setTimeout(() => trackSearch(query), 800);
    }
    return () => clearTimeout(searchDebounce.current);
  }, [query]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (value.trim()) {
      trackSearch(value.trim());
      setOpen(false);
      onSubmit();
    }
  };

  const showPanel = open && (query.length >= 2 || (query.length === 0 && trending.length > 0));

  const row = (p: Product) => (
    <Link
      key={p.id}
      to={`/product/${p.slug}`}
      onClick={handleSelect}
      className="flex min-h-14 items-center gap-3 rounded-lg p-2 transition-colors hover:bg-secondary focus-visible:bg-secondary"
    >
      <OptimizedImage src={p.images[0]} alt="" widths={[96]} sizes="48px" fit="cover" placeholder={false} className="aspect-square h-12 w-12 shrink-0 overflow-hidden rounded-[8px] bg-photo" />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-1 text-[15px] font-medium text-foreground">{p.name}</span>
        <span className="block text-sm text-muted-foreground">{p.category}</span>
      </span>
      <span className="shrink-0 text-sm font-semibold tabular-nums">{fmt.price(p.price)}</span>
    </Link>
  );

  return (
    <div
      ref={wrapperRef}
      className={`relative ${className || ''}`}
      onKeyDown={(e) => { if (e.key === 'Escape') { setOpen(false); onClose(); } }}
    >
      <form onSubmit={handleSubmit} role="search" aria-label={t('search.label')}>
        <label htmlFor={inputId} className="sr-only">{t('search.label')}</label>
        <div className="relative flex">
          <input
            id={inputId}
            type="search"
            enterKeyHint="search"
            value={value}
            onChange={(e) => { onChange(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            placeholder={placeholder}
            autoFocus={autoFocus}
            autoComplete="off"
            // aria-expanded is not allowed on a searchbox (axe aria-allowed-attr);
            // aria-controls is global and carries the relationship on its own.
            aria-controls={showPanel ? panelId : undefined}
            className="h-11 min-w-0 flex-1 rounded-l-lg border border-r-0 border-border bg-background pl-4 pr-11 text-base text-foreground placeholder:text-muted-foreground focus:border-brand-ink focus:outline-none focus:ring-[3px] focus:ring-inset focus:ring-primary/15 md:h-12 [&::-webkit-search-cancel-button]:hidden"
          />
          <button
            type="submit"
            aria-label={t('search.submit')}
            className="inline-flex h-11 w-12 shrink-0 items-center justify-center rounded-r-lg bg-primary text-primary-foreground transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:h-12 md:w-14"
          >
            <Search className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
          </button>
          {value && (
            <button
              type="button"
              onClick={() => { onChange(''); setOpen(false); }}
              className="absolute right-[52px] top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-chip text-muted-foreground hover:bg-border hover:text-foreground md:right-[60px]"
              aria-label={t('search.clear')}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </form>

      {showPanel && (
        <div id={panelId} className="absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-card border border-border bg-popover shadow-overlay">
          {query.length >= 2 ? (
            productsPending ? (
              <p className="p-5 text-center text-[15px] text-muted-foreground" role="status" aria-busy="true">{t('search.loading')}</p>
            ) : productsError ? (
              <p className="p-5 text-center text-[15px] text-muted-foreground" role="status">{t('search.error')}</p>
            ) : results.length > 0 ? (
              <div className="max-h-[60vh] overflow-y-auto p-1.5">
                {results.map(row)}
                <button
                  type="button"
                  onClick={() => { trackSearch(value.trim()); setOpen(false); onSubmit(); }}
                  className="mt-1 flex min-h-11 w-full items-center justify-center rounded-lg text-sm font-semibold text-brand-ink hover:bg-secondary"
                >
                  {t('search.seeAll', { q: value.trim() })}
                </button>
              </div>
            ) : (
              <p className="p-5 text-center text-[15px] text-muted-foreground" role="status">{t('search.noResults')}</p>
            )
          ) : (
            <div className="p-1.5">
              <p className="px-2 pb-1 pt-1.5 text-sm font-semibold text-muted-foreground">{t('search.trending')}</p>
              {trending.map(row)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
