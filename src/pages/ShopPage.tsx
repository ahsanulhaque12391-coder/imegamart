import { useState, useMemo, useEffect } from 'react';
import { useSiteSettings } from '@/lib/siteSettings';
import { useSearchParams, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Filter, X, ChevronRight, SlidersHorizontal, ChevronDown } from 'lucide-react';
import BackButton from '@/components/ui/back-button';
import { useProducts } from '@/hooks/useProducts';
import { useCategories } from '@/hooks/useCategories';
import ProductGrid from '@/components/product/ProductGrid';
import { Button } from '@/components/ui/button';
import { dlViewItemList, toGA4Item } from '@/lib/pixelEvents';
import { useShareImage } from '@/lib/shareImage';

type SortOption = 'default' | 'price_asc' | 'price_desc' | 'newest' | 'popular';

const sortLabels: Record<SortOption, string> = {
  default: 'ডিফল্ট',
  price_asc: 'দাম: কম → বেশি',
  price_desc: 'দাম: বেশি → কম',
  newest: 'নতুন আগে',
  popular: 'জনপ্রিয়',
};

export default function ShopPage() {
  const { paginationStyle } = useSiteSettings();
  const shareImage = useShareImage();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedCat = searchParams.get('cat') || '';
  const searchQuery = searchParams.get('search') || '';
  const [sortBy, setSortBy] = useState<SortOption>('default');
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [priceRange, setPriceRange] = useState<[number, number]>([0, 10000]);

  const { data: products = [] } = useProducts();
  const { data: categories = [] } = useCategories();

  const filtered = useMemo(() => {
    let result = [...products];
    if (selectedCat) result = result.filter(p => p.categorySlug === selectedCat);
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter(p => (p.name || '').toLowerCase().includes(q) || (Array.isArray(p.tags) ? p.tags : []).some(t => (t || '').toLowerCase().includes(q)) || (p.category || '').toLowerCase().includes(q));
    }
    if (inStockOnly) result = result.filter(p => p.stock > 0);
    if (priceRange[0] > 0 || priceRange[1] < 10000) {
      result = result.filter(p => p.price >= priceRange[0] && p.price <= priceRange[1]);
    }
    switch (sortBy) {
      case 'price_asc': result.sort((a, b) => a.price - b.price); break;
      case 'price_desc': result.sort((a, b) => b.price - a.price); break;
      case 'newest': result.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()); break;
      case 'popular': result.sort((a, b) => b.reviewCount - a.reviewCount); break;
    }
    return result;
  }, [products, selectedCat, searchQuery, sortBy, inStockOnly, priceRange]);

  const catName = categories.find(c => c.slug === selectedCat)?.name;
  const listId = selectedCat || 'all_products';
  const listName = catName || 'সব পণ্য';
  const activeFilterCount = (inStockOnly ? 1 : 0) + (priceRange[0] > 0 || priceRange[1] < 10000 ? 1 : 0);

  useEffect(() => {
    if (filtered.length > 0) {
      const ga4Items = filtered.slice(0, 20).map((p, idx) => toGA4Item(p, 1, { index: idx }));
      dlViewItemList(listId, listName, ga4Items);
    }
  }, [listId, filtered.length]);

  const setCat = (slug: string) => {
    if (slug) { searchParams.set('cat', slug); } else { searchParams.delete('cat'); }
    setSearchParams(searchParams);
  };

  return (
    <>
      <Helmet>
        <title>{catName ? `${catName} | I Mega Mart` : `সব পণ্য | I Mega Mart`}</title>
        <meta name="description" content={catName ? `${catName} ক্যাটাগরির সেরা পণ্য সেরা দামে। ক্যাশ অন ডেলিভারি, দ্রুত শিপিং।` : 'I Mega Mart এর সব পণ্য দেখুন। সেরা দামে কিনুন, ক্যাশ অন ডেলিভারি।'} />
        <link rel="canonical" href={`https://imegamartbd.com/shop${selectedCat ? `?cat=${selectedCat}` : ''}`} />
        <meta property="og:title" content={catName ? `${catName} | I Mega Mart` : 'সব পণ্য | I Mega Mart'} />
        <meta property="og:description" content={catName ? `${catName} ক্যাটাগরির সেরা পণ্য` : 'সব পণ্য দেখুন'} />
        <meta property="og:url" content={`https://imegamartbd.com/shop${selectedCat ? `?cat=${selectedCat}` : ''}`} />
        <meta property="og:image" content={shareImage} />
        <meta property="og:type" content="website" />
        <meta name="twitter:card" content="summary" />
      </Helmet>

      <main className="pb-20 md:pb-8">
        {/* Breadcrumb */}
        <div className="container py-4 md:py-5">
          <nav className="flex items-center gap-1.5 text-xs text-muted-foreground/60">
            <BackButton className="md:hidden mr-1" />
            <Link to="/" className="hover:text-primary transition-colors duration-500 hidden md:inline">হোম</Link>
            <ChevronRight className="w-3 h-3 hidden md:inline" />
            <span className="text-foreground font-medium">{catName || 'সব পণ্য'}</span>
          </nav>
        </div>

        {/* Category pills — sticky */}
        <div className="bg-background/80 backdrop-blur-2xl backdrop-saturate-[1.8] sticky top-[64px] md:top-[76px] z-20 border-b border-border/10">
          <div className="container">
            <div className="flex gap-2.5 overflow-x-auto scrollbar-hide py-3 -mx-1 px-1">
              <button onClick={() => setCat('')}
                className={`shrink-0 px-4 py-2 rounded-full text-xs font-medium transition-all duration-500 ${!selectedCat ? 'bg-primary text-primary-foreground shadow-sm' : 'bg-secondary/40 hover:bg-secondary/70 text-muted-foreground'}`}>
                সব ({products.length})
              </button>
              {categories.map(c => {
                const count = products.filter(p => p.categorySlug === c.slug).length;
                return (
                  <button key={c.slug} onClick={() => setCat(c.slug)}
                    className={`shrink-0 px-4 py-2 rounded-full text-xs font-medium transition-all duration-500 ${selectedCat === c.slug ? 'bg-primary text-primary-foreground shadow-sm' : 'bg-secondary/40 hover:bg-secondary/70 text-muted-foreground'}`}>
                    {c.name} ({count})
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Toolbar */}
        <div className="container">
          <div className="flex items-center justify-between py-4 md:py-5">
            <p className="text-xs text-muted-foreground/60">
              <span className="font-semibold text-foreground">{filtered.length}</span> টি পণ্য
            </p>
            <div className="flex items-center gap-2.5">
              <div className="hidden md:block">
                <select value={sortBy} onChange={e => setSortBy(e.target.value as SortOption)}
                  aria-label="পণ্য সাজান"
                  className="text-xs border border-border/20 rounded-full px-4 py-2.5 bg-secondary/20 focus:outline-none focus:ring-2 focus:ring-primary/10 transition-all duration-500">
                  {Object.entries(sortLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </div>
              <button onClick={() => setSortOpen(true)} className="md:hidden flex items-center gap-1.5 text-xs rounded-full px-4 py-2.5 bg-secondary/30 hover:bg-secondary/50 transition-all duration-500">
                <ChevronDown className="w-3.5 h-3.5" /> {sortLabels[sortBy]}
              </button>
              <button onClick={() => setFilterOpen(true)}
                className="flex items-center gap-1.5 text-xs rounded-full px-4 py-2.5 bg-secondary/30 hover:bg-secondary/50 transition-all duration-500 relative md:hidden">
                <SlidersHorizontal className="w-3.5 h-3.5" /> ফিল্টার
                {activeFilterCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 bg-primary text-primary-foreground text-[8px] font-bold rounded-full flex items-center justify-center ring-2 ring-background">{activeFilterCount}</span>
                )}
              </button>
            </div>
          </div>
        </div>

        <div className="container">
          <ProductGrid
            products={filtered}
            pageSize={12}
            listId={listId}
            listName={listName}
            paginationStyle={paginationStyle}
            emptyTitle="কোনো পণ্য পাওয়া যায়নি"
            emptyDescription="ফিল্টার পরিবর্তন করে আবার চেষ্টা করুন"
            emptyAction={
              <Button variant="outline" onClick={() => { setCat(''); setInStockOnly(false); setPriceRange([0, 10000]); }}>সব ফিল্টার মুছুন</Button>
            }
          />
        </div>

        {/* Sort sheet */}
        {sortOpen && (
          <div className="fixed inset-0 z-50 md:hidden">
            <div className="absolute inset-0 bg-foreground/30 backdrop-blur-sm" onClick={() => setSortOpen(false)} />
            <div className="absolute bottom-0 left-0 right-0 bg-background rounded-t-3xl animate-in slide-in-from-bottom duration-300">
              <div className="flex justify-center pt-3 pb-1"><div className="w-10 h-1 rounded-full bg-border/40" /></div>
              <div className="px-6 pb-3 pt-2">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-heading font-bold text-base">সর্ট করুন</h3>
                  <button onClick={() => setSortOpen(false)} className="p-2 rounded-full hover:bg-secondary/50 transition-all duration-500"><X className="w-4 h-4" /></button>
                </div>
                <div className="space-y-1 pb-4">
                  {Object.entries(sortLabels).map(([key, label]) => (
                    <button key={key} onClick={() => { setSortBy(key as SortOption); setSortOpen(false); }}
                      className={`w-full text-left px-4 py-3.5 rounded-2xl text-sm font-medium transition-all duration-500 ${sortBy === key ? 'bg-primary/8 text-primary' : 'hover:bg-secondary/50'}`}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Filter sheet */}
        {filterOpen && (
          <div className="fixed inset-0 z-50 md:hidden">
            <div className="absolute inset-0 bg-foreground/30 backdrop-blur-sm" onClick={() => setFilterOpen(false)} />
            <div className="absolute bottom-0 left-0 right-0 bg-background rounded-t-3xl max-h-[80vh] overflow-y-auto animate-in slide-in-from-bottom duration-300">
              <div className="flex justify-center pt-3 pb-1"><div className="w-10 h-1 rounded-full bg-border/40" /></div>
              <div className="px-6 pb-6 pt-2">
                <div className="flex items-center justify-between mb-5">
                  <h3 className="font-heading font-bold text-base">ফিল্টার</h3>
                  <button onClick={() => setFilterOpen(false)} className="p-2 rounded-full hover:bg-secondary/50 transition-all duration-500"><X className="w-4 h-4" /></button>
                </div>
                <div className="mb-6">
                  <p className="text-[10px] font-semibold text-muted-foreground/50 uppercase tracking-[0.2em] mb-3">স্টক</p>
                  <label className="flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-secondary/20 cursor-pointer hover:bg-secondary/40 transition-all duration-500">
                    <input type="checkbox" checked={inStockOnly} onChange={e => setInStockOnly(e.target.checked)} className="w-4 h-4 rounded accent-primary" />
                    <span className="text-sm font-medium">শুধু স্টকে আছে এমন পণ্য</span>
                  </label>
                </div>
                <div className="mb-8">
                  <p className="text-[10px] font-semibold text-muted-foreground/50 uppercase tracking-[0.2em] mb-3">মূল্য সীমা</p>
                  <div className="flex items-center gap-3">
                    <div className="flex-1">
                      <label htmlFor="price-min" className="text-[10px] text-muted-foreground/50 mb-1.5 block">সর্বনিম্ন</label>
                      <input id="price-min" type="number" value={priceRange[0]} onChange={e => setPriceRange([Number(e.target.value), priceRange[1]])}
                        className="w-full border border-border/20 rounded-xl px-4 py-3 text-sm bg-secondary/20 focus:outline-none focus:ring-2 focus:ring-primary/10 transition-all duration-500" placeholder="৳০" />
                    </div>
                    <span className="text-muted-foreground/30 mt-5">—</span>
                    <div className="flex-1">
                      <label htmlFor="price-max" className="text-[10px] text-muted-foreground/50 mb-1.5 block">সর্বোচ্চ</label>
                      <input id="price-max" type="number" value={priceRange[1]} onChange={e => setPriceRange([priceRange[0], Number(e.target.value)])}
                        className="w-full border border-border/20 rounded-xl px-4 py-3 text-sm bg-secondary/20 focus:outline-none focus:ring-2 focus:ring-primary/10 transition-all duration-500" placeholder="৳১০,০০০" />
                    </div>
                  </div>
                </div>
                <div className="flex gap-3">
                  <Button variant="outline" className="flex-1 h-12" onClick={() => { setInStockOnly(false); setPriceRange([0, 10000]); }}>রিসেট</Button>
                  <Button className="flex-1 h-12" onClick={() => setFilterOpen(false)}>{filtered.length} টি পণ্য দেখুন</Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
