import { useState } from 'react';
import { Plus, Tag } from 'lucide-react';
import type { Product } from '@/types';
import OptimizedImage from '@/components/ui/optimized-image';

interface CheckoutUpsellProps {
  products: Product[];
  onAdd: (product: Product) => void;
  currentTotal: number;
}

/** Shows related products / bundle suggestions inside checkout */
export default function CheckoutUpsell({ products, onAdd, currentTotal }: CheckoutUpsellProps) {
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());

  if (products.length === 0) return null;

  // Bundle: show savings if 2+ items added
  const bundleProducts = products.slice(0, 3);
  const bundleOriginalTotal = bundleProducts.reduce((s, p) => s + (p.originalPrice || p.price), 0);
  const bundleDiscountedTotal = bundleProducts.reduce((s, p) => s + p.price, 0);
  const bundleSavings = bundleOriginalTotal - bundleDiscountedTotal;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Tag className="w-3.5 h-3.5 text-primary" />
        <h3 className="text-xs font-semibold text-foreground">এটিও যোগ করুন</h3>
        {bundleSavings > 0 && (
          <span className="ml-auto text-[10px] font-bold text-success bg-success/8 px-2 py-0.5 rounded-full">
            ৳{bundleSavings.toLocaleString()} সেভ করুন
          </span>
        )}
      </div>

      <div className="space-y-2">
        {products.slice(0, 3).map(product => {
          const added = addedIds.has(product.id);
          const discount = product.originalPrice
            ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
            : 0;

          return (
            <div key={product.id} className="flex items-center gap-3 p-2.5 rounded-xl border border-border/30 bg-secondary/20 hover:bg-secondary/40 transition-colors">
              <OptimizedImage
                src={product.images[0]}
                alt={product.name}
                widths={[64]}
                className="w-12 h-12 rounded-lg object-cover shrink-0"
              />
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-medium line-clamp-1">{product.name}</p>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="text-xs font-bold text-primary">৳{product.price.toLocaleString()}</span>
                  {product.originalPrice && (
                    <span className="text-[10px] text-muted-foreground/40 line-through">৳{product.originalPrice.toLocaleString()}</span>
                  )}
                  {discount > 0 && (
                    <span className="text-[9px] font-bold text-destructive">-{discount}%</span>
                  )}
                </div>
              </div>
              <button
                disabled={added}
                onClick={() => {
                  onAdd(product);
                  setAddedIds(prev => new Set(prev).add(product.id));
                }}
                className={`shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-full transition-all duration-300 ${
                  added
                    ? 'bg-success/10 text-success cursor-default'
                    : 'bg-primary/10 text-primary hover:bg-primary/20 active:scale-95'
                }`}
              >
                {added ? '✓' : <Plus className="w-4 h-4" />}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
