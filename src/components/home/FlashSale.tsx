import { useRef } from 'react';
import type { Product } from '@/types';
import type { FlashSaleConfig } from '@/services/api';
import ProductCard from '@/components/product/ProductCard';
import Countdown from '@/components/common/Countdown';
import ProductRow, { RowArrows, type ProductRowHandle } from '@/components/home/ProductRow';
import SectionHeader from '@/components/common/SectionHeader';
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
  const row = useRef<ProductRowHandle>(null);
  if (products.length === 0) return null;
  const title = stripEmoji(config.title) || t('home.offerEnds');

  return (
    <section className="container section" aria-labelledby="home-offer">
      <SectionHeader
        id="home-offer"
        title={title}
        aside={<Countdown endDate={config.endDate} label={t('home.offerEnds')} />}
        action={{ href: '/shop?offer=1', label: t('common.viewAll') }}
        controls={products.length > 1 ? <RowArrows onPrev={() => row.current?.scroll(-1)} onNext={() => row.current?.scroll(1)} /> : undefined}
      />
      <ProductRow ref={row} label={title}>
        {products.map((p, i) => <ProductCard key={p.id} product={p} listId="flash_sale" listName={title} index={i} />)}
      </ProductRow>
    </section>
  );
}
