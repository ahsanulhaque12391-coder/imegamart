import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { useProducts } from '@/hooks/useProducts';
import { useProductList, toggleListed } from '@/lib/productLists';
import OptimizedImage from '@/components/ui/optimized-image';
import Price from '@/components/common/Price';
import StatusNotice from '@/components/common/StatusNotice';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

export default function ComparePage() {
  const { t } = useI18n();
  const ids = useProductList('compare');
  const { data: products = [], isLoading } = useProducts();
  const chosen = products.filter((p) => ids.includes(p.id));
  // Every specification any of the chosen products has, in first-seen order.
  const specKeys = [...new Set(chosen.flatMap((p) => (p.specifications ?? []).map((s) => s.key)))];
  return (
    <>
      <Helmet>
        <title>{t('compare.title')} | I Mega Mart</title>
        <meta name="robots" content="noindex, follow" />
      </Helmet>
      <div className="container py-4 md:py-8">
        <h1 className="mb-5">{t('compare.title')}</h1>
        {chosen.length > 0 ? (
          <div className="overflow-x-auto rounded-card border border-border">
            <table className="border-collapse text-left text-[15px]">
              <thead>
                <tr>
                  <td className="w-28" />
                  {chosen.map((p) => (
                    <th key={p.id} scope="col" className="w-40 min-w-40 p-3 align-top font-medium">
                      <Link to={`/product/${p.slug}`} className="block hover:text-brand-ink">
                        <OptimizedImage src={p.images[0]} alt="" widths={[160, 240]} sizes="160px" fit="contain" placeholder={false} className="mb-2 aspect-square w-full overflow-hidden rounded-[8px] bg-photo" />
                        <span className="line-clamp-2">{p.name}</span>
                      </Link>
                      <Button variant="ghost" size="sm" className="mt-1 -ml-3" onClick={() => toggleListed('compare', p.id)}>
                        <X aria-hidden="true" />{t('wishlist.remove')}<span className="sr-only">: {p.name}</span>
                      </Button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="[&_td]:border-t [&_td]:border-border [&_td]:p-3 [&_th]:border-t [&_th]:border-border [&_th]:p-3 [&_th]:font-medium [&_th]:text-muted-foreground">
                <tr>
                  <th scope="row">{t('compare.price')}</th>
                  {chosen.map((p) => <td key={p.id}><Price price={p.price} originalPrice={p.originalPrice} size="sm" /></td>)}
                </tr>
                <tr>
                  <th scope="row">{t('compare.availability')}</th>
                  {chosen.map((p) => <td key={p.id}>{p.stock > 0 ? t('product.inStock') : p.allowPreorder ? t('product.preorderNow') : t('product.outOfStock')}</td>)}
                </tr>
                <tr>
                  <th scope="row">{t('nav.categories')}</th>
                  {chosen.map((p) => <td key={p.id}>{p.category}</td>)}
                </tr>
                {specKeys.map((key) => (
                  <tr key={key}>
                    <th scope="row">{key}</th>
                    {chosen.map((p) => <td key={p.id}>{p.specifications?.find((s) => s.key === key)?.value ?? '—'}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : !isLoading && (
          <StatusNotice title={t('compare.empty')} description={t('compare.emptyHint')}
            action={<Button asChild><Link to="/shop">{t('nav.shop')}</Link></Button>} />
        )}
      </div>
    </>
  );
}
