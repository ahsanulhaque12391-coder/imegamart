import { useState } from 'react';
import { Check, Plus } from 'lucide-react';
import type { Product } from '@/types';
import OptimizedImage from '@/components/ui/optimized-image';
import Price from '@/components/common/Price';
import { useI18n } from '@/lib/i18n';

interface CheckoutUpsellProps {
  products: Product[];
  /** Returns whether the line actually joined the order. */
  onAdd: (product: Product) => boolean;
  /** Unused; kept for API compatibility. */
  currentTotal?: number;
}

/** Related in-stock products from the same category. No bundle savings are implied. */
export default function CheckoutUpsell({ products, onAdd }: CheckoutUpsellProps) {
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());
  const { t } = useI18n();
  if (products.length === 0) return null;

  return (
    <div>
      <h2 className="mb-3 text-base font-semibold">{t('checkout.upsellTitle')}</h2>
      <ul className="space-y-2">
        {products.slice(0, 3).map((product) => {
          const added = addedIds.has(product.id);
          return (
            <li key={product.id} className="flex items-center gap-3 rounded-lg border border-border p-2.5">
              <OptimizedImage src={product.images[0]} alt="" widths={[128]} sizes="56px" fit="cover" placeholder={false} className="aspect-square h-14 w-14 shrink-0 overflow-hidden rounded-[8px] bg-photo" />
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-[15px] font-medium leading-snug">{product.name}</p>
                <Price price={product.price} originalPrice={product.originalPrice} size="sm" showDiscount={false} />
              </div>
              <button
                type="button"
                disabled={added}
                // Only mark it added if it was. The tick used to appear even
                // when stock refused the line, so the card said "added" next
                // to a total that had not moved.
                onClick={() => { if (onAdd(product)) setAddedIds((prev) => new Set(prev).add(product.id)); }}
                aria-label={added ? t('checkout.upsellAdded') : t('checkout.upsellAdd', { name: product.name })}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-input transition-colors hover:bg-secondary disabled:border-success/40 disabled:text-success"
              >
                {added ? <Check className="h-5 w-5" aria-hidden="true" /> : <Plus className="h-5 w-5" aria-hidden="true" />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
