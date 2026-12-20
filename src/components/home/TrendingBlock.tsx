import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import type { Product } from '@/types';
import { useCart } from '@/contexts/CartContext';
import OptimizedImage from '@/components/ui/optimized-image';
import { trackAddToCart } from '@/lib/pixelEvents';
import { flyToCart } from '@/lib/flyToCart';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { hasRequiredOptions } from '@/lib/product';
import { setBuyNowItem } from '@/lib/buyNowItem';

/**
 * Trending / top-selling block (item 18): 4 admin-ticked products
 * (Admin -> Products -> Trending tick = isTrending), 2 per row.
 * Mobile (Ghorer Bazar Top Selling style): vertical card, large square
 * image on top, name/price/Save pill below, full-width stacked buttons.
 * Desktop: wide horizontal card, image left, buttons side by side.
 * Hidden entirely when nothing is ticked.
 */
export default function TrendingBlock({ products }: { products: Product[] }) {
  const { t } = useI18n();
  const items = products.filter((p) => p.isTrending).slice(0, 4);
  if (items.length === 0) return null;
  return (
    <section className="container section" aria-labelledby="home-trending">
      <h2 id="home-trending" className="mb-5 font-heading text-2xl font-bold tracking-[-0.02em] text-foreground md:text-[32px]">
        {t('home.trendingTitle')}
      </h2>
      <ul className="grid grid-cols-2 items-stretch gap-3 md:gap-6">
        {items.map((p) => (
          <TrendingCard key={p.id} product={p} />
        ))}
      </ul>
    </section>
  );
}

function TrendingCard({ product }: { product: Product }) {
  const { addToCart } = useCart();
  const navigate = useNavigate();
  const { t } = useI18n();
  const fmt = useFormat();
  const href = `/product/${product.slug}`;
  const outOfStock = product.stock <= 0;
  const needsOptions = hasRequiredOptions(product);
  const save = product.originalPrice && product.originalPrice > product.price
    ? product.originalPrice - product.price
    : 0;

  const handleAdd = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (needsOptions) { navigate(href); return; }
    if (!addToCart(product)) { toast.error(t('toast.stockLimit')); return; }
    trackAddToCart({ id: product.id, name: product.name, price: product.price, category: product.category }, 1);
    flyToCart({ origin: e.currentTarget, imageUrl: product.images[0] });
    toast.success(t('toast.added'), { action: { label: t('toast.viewCart'), onClick: () => navigate('/cart') } });
  };
  const handleBuyNow = () => {
    if (needsOptions) { navigate(href); return; }
    setBuyNowItem({ productId: product.id, quantity: 1 });
    navigate('/checkout?mode=buynow');
  };

  return (
    <li className="flex min-w-0 flex-col overflow-hidden rounded-card border border-border bg-card md:grid md:grid-cols-[40%_minmax(0,1fr)]">
      <Link to={href} className="relative block aspect-square w-full shrink-0 overflow-hidden bg-photo md:row-span-2 md:aspect-auto md:min-h-[190px]" aria-label={product.name}>
        <OptimizedImage src={product.images[0]} alt={product.name} widths={[320, 480, 640]} sizes="(max-width: 768px) calc((100vw - 44px) / 2), 340px" fit="cover" className="absolute inset-0 h-full w-full" />
        {product.isBestSeller && (
          <span className="absolute left-1.5 top-1.5 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground md:left-2 md:top-2 md:px-2 md:text-[11px]">
            {t('card.bestSeller')}
          </span>
        )}
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-3 md:gap-2 md:p-5 md:pb-2">
        <Link to={href} className="line-clamp-2 min-h-[2.6em] font-heading text-sm font-semibold leading-snug text-foreground hover:underline md:min-h-0 md:text-xl">
          {product.name}
        </Link>
        <span className="w-fit whitespace-nowrap rounded-full bg-secondary px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground md:px-2 md:text-[11px]">
          {t('card.codAvailable')}
        </span>
        <div className="mt-auto flex flex-nowrap items-center gap-x-1 pt-1 md:gap-x-1.5">
          <span className="whitespace-nowrap text-base font-bold leading-none text-primary min-[400px]:text-lg md:text-2xl">{fmt.price(product.price)}</span>
          {save > 0 && (
            <>
              <span className="whitespace-nowrap text-[11px] text-muted-foreground line-through md:text-sm">{fmt.price(product.originalPrice!)}</span>
              <span className="whitespace-nowrap rounded-full bg-success px-1 py-0.5 text-[9px] min-[400px]:px-1.5 min-[400px]:text-[10px] font-semibold leading-none text-success-foreground md:px-2 md:text-[11px]">{t('card.saveAmount', { amount: fmt.price(save) })}</span>
            </>
          )}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2 px-3 pb-3 md:col-start-2 md:grid-cols-2 md:px-5 md:pb-5">
          <button type="button" onClick={handleAdd} disabled={outOfStock}
            className="inline-flex h-11 w-full items-center justify-center rounded-lg border border-primary/60 bg-card px-2 text-sm font-semibold text-primary transition-colors hover:bg-primary/5 disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground/50 md:text-sm">
            {t('product.addToCart')}
          </button>
          <button type="button" onClick={handleBuyNow} disabled={outOfStock}
            className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-primary px-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:bg-secondary disabled:text-muted-foreground">
            {t('product.buyNow')}
          </button>
      </div>
    </li>
  );
}
