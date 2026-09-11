import { Helmet } from 'react-helmet-async';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Home, Search, ShoppingBag } from 'lucide-react';
import { useProducts } from '@/hooks/useProducts';
import OptimizedImage from '@/components/ui/optimized-image';

const NotFound = () => {
  const location = useLocation();
  const { data: products = [] } = useProducts();
  const suggested = products.slice(0, 4);

  return (
    <>
      <Helmet>
        <title>পৃষ্ঠা পাওয়া যায়নি | I Mega Mart</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <main className="container py-16 text-center">
        <p className="text-8xl font-heading font-extrabold text-primary/15 mb-2 select-none">404</p>
        <h1 className="text-2xl font-heading font-bold mb-2">পৃষ্ঠাটি খুঁজে পাওয়া যায়নি</h1>
        <p className="text-muted-foreground mb-8 max-w-md mx-auto">
          আপনি যে পৃষ্ঠাটি খুঁজছেন (<code className="text-xs bg-secondary px-1.5 py-0.5 rounded">{location.pathname}</code>) সেটি সরানো হয়েছে বা বিদ্যমান নেই।
        </p>
        <div className="flex flex-wrap gap-3 justify-center mb-12">
          <Link to="/"><Button><Home className="w-4 h-4 mr-2" /> হোমপেজে যান</Button></Link>
          <Link to="/shop"><Button variant="outline"><Search className="w-4 h-4 mr-2" /> শপ ব্রাউজ করুন</Button></Link>
        </div>
        {suggested.length > 0 && (
          <div className="max-w-2xl mx-auto">
            <h2 className="text-lg font-heading font-semibold mb-4 flex items-center justify-center gap-2">
              <ShoppingBag className="w-5 h-5 text-primary" /> জনপ্রিয় পণ্য দেখুন
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {suggested.map(p => (
                <Link key={p.id} to={`/product/${p.slug}`} className="group rounded-xl border bg-card p-3 hover:shadow-md transition-shadow text-left">
                  <OptimizedImage src={p.images[0]} alt={p.name} widths={[200, 400]} aspectRatio="aspect-square" className="rounded-lg mb-2" />
                  <p className="text-xs font-medium line-clamp-2">{p.name}</p>
                  <p className="text-sm font-bold text-primary mt-1">৳{p.price}</p>
                </Link>
              ))}
            </div>
          </div>
        )}
      </main>
    </>
  );
};

export default NotFound;
