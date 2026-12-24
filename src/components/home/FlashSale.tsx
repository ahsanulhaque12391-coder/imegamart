import type { Product } from '@/types';
import type { FlashSaleConfig } from '@/services/api';
import { Zap } from 'lucide-react';
import ProductCard from '@/components/product/ProductCard';
import Countdown from '@/components/common/Countdown';
import { useI18n } from '@/lib/i18n';
import { stripEmoji } from '@/lib/format';
import { OFFERS_PATH } from '@/lib/storeLinks';
import { Link } from 'react-router-dom';

interface FlashSaleProps { config: FlashSaleConfig; products: Product[]; }

/** Flash sale: red banner bar with countdown boxes, then the 2/3/4/5 grid. */
export default function FlashSale({ config, products }: FlashSaleProps) {
  const { t } = useI18n();
  if (products.length === 0) return null;
  const title = stripEmoji(config.title) || t('home.flashSale');
  return (
    <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8" aria-labelledby="home-offer">
      <div className="mb-5 flex items-center justify-between gap-2 rounded-xl bg-gradient-to-r from-primary to-[#ff5a66] px-3 py-3.5 min-[380px]:gap-3 min-[380px]:px-4 text-white shadow-sm sm:mb-6 sm:rounded-2xl sm:px-6 sm:py-4">
        <div className="flex min-w-0 items-center gap-3">
          <Zap className="h-6 w-6 shrink-0 fill-amber-300/20 text-amber-300 sm:h-7 sm:w-7" aria-hidden="true" />
          <div className="min-w-0">
            <h2 id="home-offer" className="truncate text-sm font-extrabold min-[380px]:text-base leading-tight sm:text-2xl tracking-[0.01em] sm:text-2xl">{title}</h2>
            <p className="mt-1 truncate text-[11px] font-medium tracking-[0.02em] text-white/85 sm:text-xs">{t('home.limitedOffer')}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Countdown endDate={config.endDate} label={t('home.offerEnds')} variant="boxes" />
          <Link to={OFFERS_PATH} className="hidden shrink-0 rounded-lg bg-white/15 px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-white hover:text-primary sm:inline-flex">
            {t('common.viewAll')}
          </Link>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 lg:gap-5">
        {products.map((p, i) => (
          <div key={p.id} className="h-full min-w-0"><ProductCard product={p} listId="flash_sale" listName={title} index={i} /></div>
        ))}
      </div>
    </section>
  );
}
