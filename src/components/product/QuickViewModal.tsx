import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import ProductMediaGallery from '@/components/product/ProductMediaGallery';
import Price from '@/components/common/Price';
import RatingInline from '@/components/common/RatingInline';
import QuantityStepper from '@/components/common/QuantityStepper';
import { useCart } from '@/contexts/CartContext';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { useReviewSummaries } from '@/hooks/useReviewSummary';
import { dlSelectItem, toGA4Item, trackAddToCart } from '@/lib/pixelEvents';
import { flyToCart } from '@/lib/flyToCart';
import type { Product } from '@/types';

interface QuickViewModalProps {
  product: Product;
  open: boolean;
  onClose: () => void;
  onBuyNow?: () => void;
  listId?: string;
  listName?: string;
  index?: number;
}

/** Radix Dialog supplies focus trapping, Escape-to-close and focus return. */
export default function QuickViewModal({ product, open, onClose, onBuyNow, listId, listName, index }: QuickViewModalProps) {
  const { addToCart } = useCart();
  const { t } = useI18n();
  const fmt = useFormat();
  const [qty, setQty] = useState(1);
  const summary = useReviewSummaries().get(product.id);
  const outOfStock = product.stock <= 0;
  const lowStock = product.stock > 0 && product.stock <= 5;

  const trackSelect = () => {
    if (listId && listName) {
      dlSelectItem(listId, listName, toGA4Item(product, qty, { index, item_list_id: listId, item_list_name: listName }));
    }
  };

  const handleAdd = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!addToCart(product, qty)) {
      toast.error(t('toast.stockLimit'));
      return;
    }
    trackAddToCart({ id: product.id, name: product.name, price: product.price, category: product.category }, qty);
    flyToCart({ origin: e.currentTarget, imageUrl: product.images[0] });
    toast.success(t('toast.added'));
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={t('common.close')} className="max-h-[92dvh] max-w-4xl gap-0 overflow-y-auto rounded-card p-0">
        <div className="grid md:grid-cols-2">
          <div className="border-b border-border p-4 md:border-b-0 md:border-r md:p-6">
            <ProductMediaGallery images={product.images} media={product.media} productName={product.name} />
          </div>

          <div className="flex flex-col gap-4 p-5 md:p-6">
            {product.brand && <p className="text-sm font-medium text-muted-foreground">{product.brand}</p>}
            <DialogTitle className="pr-10 text-xl font-bold leading-snug">{product.name}</DialogTitle>
            <DialogDescription className="sr-only">{product.shortDescription || product.name}</DialogDescription>
            {summary && <RatingInline average={summary.average} count={summary.count} variant="full" />}
            <Price price={product.price} originalPrice={product.originalPrice} size="lg" />

            {(product.shortDescription || product.description) && (
              <p className="line-clamp-3 text-[15px] text-muted-foreground">{product.shortDescription || product.description}</p>
            )}

            <p className={`text-[15px] font-medium ${outOfStock ? 'text-destructive' : lowStock ? 'text-warning-foreground' : 'text-success'}`}>
              {outOfStock ? t('product.outOfStock') : lowStock ? t('product.onlyLeft', { count: fmt.number(product.stock) }) : t('product.inStock')}
            </p>

            {!outOfStock && (
              <div>
                <span className="field-label">{t('product.quantity')}</span>
                <QuantityStepper value={qty} onChange={setQty} max={product.stock} label={t('product.quantity')} />
              </div>
            )}

            <div className="mt-auto flex flex-col gap-2 pt-2 sm:flex-row">
              <Button size="lg" className="flex-1" disabled={outOfStock} onClick={() => { trackSelect(); onClose(); onBuyNow?.(); }}>
                {t('product.buyNow')}
              </Button>
              <Button size="lg" variant="primaryOutline" className="flex-1" disabled={outOfStock} onClick={handleAdd}>
                <ShoppingCart aria-hidden="true" />
                {t('product.addToCart')}
              </Button>
            </div>
            <Link
              to={`/product/${product.slug}`}
              onClick={() => { trackSelect(); onClose(); }}
              className="inline-flex min-h-11 items-center justify-center text-[15px] font-medium text-foreground underline underline-offset-4 hover:text-brand-ink"
            >
              {t('product.detailsLink')}
            </Link>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
