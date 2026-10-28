import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useProducts } from '@/hooks/useProducts';
import ProductCard from '@/components/product/ProductCard';
import StatusNotice from '@/components/common/StatusNotice';

const NotFound = () => {
  const { data: products = [] } = useProducts();
  const suggested = products.filter((p) => p.stock > 0).slice(0, 4);

  return (
    <>
      <Helmet>
        <title>Page not found | I Mega Mart</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="container pb-12">
        <h1 className="sr-only">Page not found</h1>
        <StatusNotice
          title="We couldn't find that page"
          description="The link may be wrong or the page may have been removed."
          action={<><Button asChild><Link to="/shop">Shop all products</Link></Button><Button asChild variant="outline"><Link to="/">Go to homepage</Link></Button></>}
        />
        {suggested.length > 0 && (
          <section aria-labelledby="nf-products">
            <h2 id="nf-products" className="mb-4 text-xl font-bold">More products</h2>
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4 md:gap-4">
              {suggested.map((p, i) => <ProductCard key={p.id} product={p} listId="not_found" listName="Not Found" index={i} />)}
            </div>
          </section>
        )}
      </div>
    </>
  );
};

export default NotFound;
