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
        <title>পৃষ্ঠা পাওয়া যায়নি | I Mega Mart</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="container pb-12">
        <h1 className="sr-only">পৃষ্ঠা পাওয়া যায়নি</h1>
        <StatusNotice
          title="পৃষ্ঠাটি খুঁজে পাওয়া যায়নি"
          description="লিংকটি ভুল হতে পারে বা পৃষ্ঠাটি সরিয়ে ফেলা হয়েছে।"
          action={<><Button asChild><Link to="/shop">সব পণ্য দেখুন</Link></Button><Button asChild variant="outline"><Link to="/">হোমপেজে যান</Link></Button></>}
        />
        {suggested.length > 0 && (
          <section aria-labelledby="nf-products">
            <h2 id="nf-products" className="mb-4 text-xl font-bold">আরও পণ্য দেখুন</h2>
            <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
              {suggested.map((p, i) => <ProductCard key={p.id} product={p} listId="not_found" listName="Not Found" index={i} />)}
            </div>
          </section>
        )}
      </div>
    </>
  );
};

export default NotFound;
