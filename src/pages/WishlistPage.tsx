import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { useProducts } from '@/hooks/useProducts';
import { useProductList } from '@/lib/productLists';
import ProductCard from '@/components/product/ProductCard';
import StatusNotice from '@/components/common/StatusNotice';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

export default function WishlistPage() {
  const { t } = useI18n();
  const ids = useProductList('wishlist');
  const { data: products = [], isLoading } = useProducts();
  const saved = products.filter((p) => ids.includes(p.id));
  return (
    <>
      <Helmet>
        <title>{t('nav.wishlist')} | I Mega Mart</title>
        <meta name="robots" content="noindex, follow" />
      </Helmet>
      <div className="container py-4 md:py-8">
        <h1 className="mb-5">{t('nav.wishlist')}</h1>
        {saved.length > 0 ? (
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
            {saved.map((p, i) => <ProductCard key={p.id} product={p} listId="wishlist" listName="Wishlist" index={i} />)}
          </div>
        ) : !isLoading && (
          <StatusNotice title={t('wishlist.empty')} description={t('wishlist.emptyHint')}
            action={<Button asChild><Link to="/shop">{t('nav.shop')}</Link></Button>} />
        )}
      </div>
    </>
  );
}
