import type { Product } from '@/types';
import type { FlashSaleConfig } from '@/services/api';
import ProductCard from '@/components/product/ProductCard';
import Countdown from '@/components/common/Countdown';
import ProductRow from '@/components/home/ProductRow';
import { useI18n } from '@/lib/i18n';
import { stripEmoji } from '@/lib/format';

interface FlashSaleProps {
  config: FlashSaleConfig;
  products: Product[];
}

/**
 * The single genuine offer on the homepage — Index renders it only when
 * isFlashSaleLive() (lib/offers) confirms an admin-set, future end date.
 */
export default function FlashSale({ config, products }: FlashSaleProps) {
  const { t } = useI18n();
  if (products.length === 0) return null;
  const title = stripEmoji(config.title) || t('home.offerEnds');

  return (
    <section className="section bg-secondary/60" aria-labelledby="home-offer">
      <div className="container">
        <div className="mb-4 flex flex-col gap-3 md:mb-6 md:flex-row md:items-end md:justify-between">
          <h2 id="home-offer" className="text-xl font-bold md:text-2xl">{title}</h2>
          <Countdown endDate={config.endDate} label={t('home.offerEnds')} />
        </div>
        <ProductRow label={title}>
          {products.map((p, i) => <ProductCard key={p.id} product={p} listId="flash_sale" listName={title} index={i} />)}
        </ProductRow>
      </div>
    </section>
  );
}
