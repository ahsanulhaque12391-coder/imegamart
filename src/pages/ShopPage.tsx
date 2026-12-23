import { useState, useMemo, useEffect, useRef } from 'react';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { SlidersHorizontal, X, ChevronRight } from 'lucide-react';
import { useSiteSettings } from '@/lib/siteSettings';
import { useProducts } from '@/hooks/useProducts';
import { useCategories } from '@/hooks/useCategories';
import { categoryTree, familySlugs } from '@/lib/categoryTree';
import { useFlashSaleConfig } from '@/hooks/useSettings';
import { isFlashSaleLive, hotOfferProducts } from '@/lib/offers';
import { useReviewSummaries } from '@/hooks/useReviewSummary';
import { useModalA11y } from '@/hooks/useModalA11y';
import ProductGrid from '@/components/product/ProductGrid';
import StatusNotice from '@/components/common/StatusNotice';
import { Button } from '@/components/ui/button';
import { trackViewItemList } from '@/lib/pixelEvents';
import PageHead from '@/components/seo/PageHead';
import { BreadcrumbJsonLd } from '@/components/seo/JsonLd';
import NotFound from '@/pages/NotFound';
import { useShareImage } from '@/lib/shareImage';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import { categoryPath, OFFERS_PATH, storeLink } from '@/lib/storeLinks';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';

type SortOption = 'default' | 'price_asc' | 'price_desc' | 'popular';
const SORTS: SortOption[] = ['default', 'price_asc', 'price_desc', 'popular'];
const SORT_LABEL: Record<SortOption, string> = {
  default: 'shop.sortDefault', price_asc: 'shop.sortPriceAsc', price_desc: 'shop.sortPriceDesc', popular: 'shop.sortPopular',
};
const PAGE_SIZE = 12;
const sideLink = (open: boolean) => `flex min-h-10 w-full items-center justify-between rounded-lg px-2.5 text-left text-[15px] hover:bg-secondary ${open ? 'bg-secondary font-semibold' : ''}`;

const toNum = (v: string | null) => (v !== null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null);

/** Stock + price filters; used in the desktop sidebar and the mobile sheet. */
function FilterFields({ idPrefix, inStock, onStock, draft, setDraft, onApply }: {
  idPrefix: string; inStock: boolean; onStock: (v: boolean) => void;
  draft: { min: string; max: string }; setDraft: (d: { min: string; max: string }) => void; onApply: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="mb-2 text-base font-semibold">{t('shop.stock')}</legend>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
          <input type="checkbox" checked={inStock} onChange={(e) => onStock(e.target.checked)} className="h-5 w-5 accent-primary" />
          {t('shop.inStockOnly')}
        </label>
      </fieldset>
      <form onSubmit={(e) => { e.preventDefault(); onApply(); }}>
        <fieldset>
          <legend className="mb-2 text-base font-semibold">{t('shop.priceRange')}</legend>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label htmlFor={`${idPrefix}-min`} className="mb-1 block text-sm text-muted-foreground">{t('shop.min')}</label>
              <input id={`${idPrefix}-min`} type="number" inputMode="numeric" min={0} value={draft.min} onChange={(e) => setDraft({ ...draft, min: e.target.value })} className="field-control min-h-11" />
            </div>
            <span className="pb-3 text-muted-foreground" aria-hidden="true">–</span>
            <div className="flex-1">
              <label htmlFor={`${idPrefix}-max`} className="mb-1 block text-sm text-muted-foreground">{t('shop.max')}</label>
              <input id={`${idPrefix}-max`} type="number" inputMode="numeric" min={0} value={draft.max} onChange={(e) => setDraft({ ...draft, max: e.target.value })} className="field-control min-h-11" />
            </div>
          </div>
          <Button type="submit" variant="outline" className="mt-3 w-full">{t('shop.apply')}</Button>
        </fieldset>
      </form>
    </div>
  );
}

/** All products (/shop), one category (/collections/SLUG) and the offers (/offers), each narrowed down by the query string. */
export default function ShopPage() {
  const { paginationStyle } = useSiteSettings();
  const shareImage = useShareImage();
  const { t } = useI18n();
  const fmt = useFormat();
  const [params, setParams] = useSearchParams();
  const { slug: pageSlug = '' } = useParams<{ slug: string }>();
  const { pathname, search } = useLocation();
  const offersPage = pathname.toLowerCase().replace(/\/+$/, '') === OFFERS_PATH;
  const searchQuery = params.get('search') || '';
  const sortParam = params.get('sort') as SortOption;
  const sortBy: SortOption = SORTS.includes(sortParam) ? sortParam : 'default';
  const inStockOnly = params.get('stock') === '1';
  const offerOnly = offersPage || params.get('offer') === '1';
  const { data: flash } = useFlashSaleConfig();
  const flashLive = isFlashSaleLive(flash);
  const minPrice = toNum(params.get('min'));
  const maxPrice = toNum(params.get('max'));
  const page = Math.max(1, Number(params.get('page')) || 1);

  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState({ min: minPrice?.toString() ?? '', max: maxPrice?.toString() ?? '' });
  useEffect(() => { setDraft({ min: minPrice?.toString() ?? '', max: maxPrice?.toString() ?? '' }); }, [minPrice, maxPrice]);
  useModalA11y(sheetOpen, sheetRef, () => setSheetOpen(false));

  const { data: products = [], isPending: isLoading, isError, refetch, fetchStatus } = useProducts();
  const { data: categories = [], isSuccess: categoriesKnown } = useCategories();
  // Any letter case opens a category, as on the server.
  const category = pageSlug ? categories.find((c) => c.slug.toLowerCase() === pageSlug.toLowerCase()) : undefined;
  const selectedCat = category?.slug ?? pageSlug;
  const summaries = useReviewSummaries();

  /** Every filter change is a new history entry (reversible with Back) and resets to page 1. */
  const update = (changes: Record<string, string | null>, keepPage = false) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v === null || v === '' ? next.delete(k) : next.set(k, v)));
    if (!keepPage) next.delete('page');
    setParams(next);
  };

  const applyPrice = () => {
    let lo = toNum(draft.min);
    let hi = toNum(draft.max);
    if (lo !== null && hi !== null && lo > hi) [lo, hi] = [hi, lo];
    update({ min: lo?.toString() ?? null, max: hi?.toString() ?? null });
    setSheetOpen(false);
  };

  const shopCategories = useMemo(() => categoryTree(categories, products), [categories, products]);
  // The open top-level category: the selected one, or the parent of the selected subcategory.
  const openCat = shopCategories.find((c) => c.slug === selectedCat || c.children.some((k) => k.slug === selectedCat));

  const filtered = useMemo(() => {
    let result = [...products];
    if (selectedCat) {
      const slugs = familySlugs(categories, selectedCat);
      result = result.filter((p) => slugs.includes(p.categorySlug));
    }
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter((p) => (p.name || '').toLowerCase().includes(q) || (p.tags || []).some((tag) => (tag || '').toLowerCase().includes(q)) || (p.category || '').toLowerCase().includes(q));
    }
    if (inStockOnly) result = result.filter((p) => p.stock > 0);
    if (offerOnly) result = hotOfferProducts(result, flashLive);
    if (minPrice !== null) result = result.filter((p) => p.price >= minPrice);
    if (maxPrice !== null) result = result.filter((p) => p.price <= maxPrice);
    switch (sortBy) {
      case 'price_asc': result.sort((a, b) => a.price - b.price); break;
      case 'price_desc': result.sort((a, b) => b.price - a.price); break;
      case 'popular': result.sort((a, b) => (summaries.get(b.id)?.count ?? 0) - (summaries.get(a.id)?.count ?? 0)); break;
    }
    return result;
  }, [products, categories, selectedCat, searchQuery, sortBy, inStockOnly, offerOnly, flashLive, minPrice, maxPrice, summaries]);

  const catName = category?.name;
  const listId = selectedCat || 'all_products';
  const listName = catName || 'All products';

  useEffect(() => {
    if (filtered.length > 0) {
      trackViewItemList(listId, listName, filtered.slice(0, 20));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listId, filtered.length]);

  const chips: { key: string; label: string; clear: Record<string, null> }[] = [];
  if (searchQuery) chips.push({ key: 'search', label: `“${searchQuery}”`, clear: { search: null } });
  if (inStockOnly) chips.push({ key: 'stock', label: t('shop.inStockOnly'), clear: { stock: null } });
  if (offerOnly && !offersPage) chips.push({ key: 'offer', label: t('shop.offerOnly'), clear: { offer: null } });
  if (minPrice !== null || maxPrice !== null) {
    chips.push({ key: 'price', label: t('shop.priceChip', { min: fmt.price(minPrice ?? 0), max: maxPrice !== null ? fmt.price(maxPrice) : '∞' }), clear: { min: null, max: null } });
  }
  const filterCount = (inStockOnly ? 1 : 0) + (minPrice !== null || maxPrice !== null ? 1 : 0);
  const clearAll = () => setParams(new URLSearchParams(sortBy !== 'default' ? { sort: sortBy } : {}));

  const heading = catName || (offersPage ? t('nav.offers') : searchQuery ? t('shop.searchResults', { q: searchQuery }) : t('shop.allProducts'));
  // The same page narrowed down, or offers without any product, is not a page for search engines (boot.php decides the same way).
  const narrowed = chips.length > 0 || page > 1 || sortBy !== 'default';
  /** Another category keeps the filters, and starts at its first page. */
  const inCategory = (path: string) => {
    const keep = new URLSearchParams(params);
    ['cat', 'offer', 'page'].forEach((key) => keep.delete(key));
    return { pathname: path, search: keep.toString() };
  };

  const sortSelect = (id: string) => (
    // min-w-0 all the way down: a w-auto <select> is sized by its longest
    // option, and with a shrink-0 label beside it the pair could not give any
    // width back. At 360px that pushed the row 18px past the screen.
    <div className="flex min-w-0 items-center gap-2">
      <label htmlFor={id} className="shrink-0 text-sm font-medium text-muted-foreground">{t('shop.sort')}</label>
      <select id={id} value={sortBy} onChange={(e) => update({ sort: e.target.value === 'default' ? null : e.target.value })}
        className="field-control min-h-11 w-auto min-w-0 py-2 pr-8">
        {SORTS.map((s) => <option key={s} value={s}>{t(SORT_LABEL[s])}</option>)}
      </select>
    </div>
  );

  // A link from before December 2026, tapped inside the app; the server redirects the others.
  const present = pageSlug || offersPage ? '' : storeLink(`/shop${search}`);
  const oldCat = params.get('cat');
  if (present && present !== `/shop${search}` && (!oldCat || categories.some((c) => c.slug === oldCat))) return <Navigate to={present} replace />;
  if (pageSlug && categoriesKnown && !category) return <NotFound />;

  return (
    <>
      {/* boot.php has sent the category's own title; until its name is known, leave that one alone. */}
      {!pageSlug && <PageHead path={offersPage ? '/offers' : '/shop'} noindex={narrowed || (offersPage && !isLoading && filtered.length === 0)} />}
      {category && (
        <Helmet>
          <title>{`${category.name} | I Mega Mart`}</title>
          <meta name="description" content={`Shop ${category.name} at I Mega Mart. Cash on delivery, nationwide delivery.`} />
          <link rel="canonical" href={`${SITE_ORIGIN}${categoryPath(category.slug)}`} />
          {narrowed && <meta name="robots" content="noindex, follow" />}
          <meta property="og:title" content={`${category.name} | I Mega Mart`} />
          <meta property="og:url" content={`${SITE_ORIGIN}${categoryPath(category.slug)}`} />
          <meta property="og:image" content={shareImage} />
          <meta property="og:type" content="website" />
          <meta name="twitter:card" content="summary_large_image" />
        </Helmet>
      )}
      {category && (
        <BreadcrumbJsonLd items={[
          { name: t('nav.home'), url: SITE_ORIGIN },
          { name: t('nav.shop'), url: `${SITE_ORIGIN}/shop` },
          { name: category.name, url: `${SITE_ORIGIN}${categoryPath(category.slug)}` },
        ]} />
      )}

      <div className="container py-4 md:py-6">
        <nav aria-label="Breadcrumb" className="mb-3 flex items-center gap-1.5 text-sm text-muted-foreground">
          <Link to="/" className="tap-safe tap-safe-x inline-flex min-h-6 min-w-6 items-center justify-center hover:text-foreground">{t('nav.home')}</Link>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
          {catName || offersPage ? <Link to="/shop" className="tap-safe tap-safe-x inline-flex min-h-6 min-w-6 items-center justify-center hover:text-foreground">{t('nav.shop')}</Link> : <span aria-current="page" className="text-foreground">{t('nav.shop')}</span>}
          {(catName || offersPage) && <><ChevronRight className="h-4 w-4" aria-hidden="true" /><span aria-current="page" className="text-foreground">{catName || t('nav.offers')}</span></>}
        </nav>

        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1>{heading}</h1>
            {!isLoading && !isError && <p className="mt-1 text-[15px] text-muted-foreground" aria-live="polite">{t('shop.results', { count: fmt.number(filtered.length) })}</p>}
          </div>
          <div className="hidden lg:block">{sortSelect('shop-sort')}</div>
        </div>

        {shopCategories.length > 0 && (
          <nav className="-mx-4 mb-4 overflow-x-auto px-4 scrollbar-hide lg:hidden" aria-label={t('shop.categoryNav')}>
            <div className="flex gap-2.5 pb-1">
              <Link to={inCategory('/shop')} className="chip" aria-current={!selectedCat && !offersPage ? 'true' : undefined}>
                {t('shop.all')} <span className="text-xs opacity-75">{fmt.number(products.length)}</span>
              </Link>
              {shopCategories.map((c) => (
                <Link key={c.slug} to={inCategory(categoryPath(c.slug))} className="chip" aria-current={openCat?.slug === c.slug ? 'true' : undefined}>
                  {c.name} <span className="text-xs opacity-75">{fmt.number(c.count)}</span>
                </Link>
              ))}
            </div>
            {openCat && openCat.children.length > 0 && (
              <div className="mt-2 flex gap-2.5 pb-1">
                {openCat.children.map((k) => (
                  <Link key={k.slug} to={inCategory(categoryPath(selectedCat === k.slug ? openCat.slug : k.slug))} className="chip" aria-current={selectedCat === k.slug ? 'true' : undefined}>
                    {k.name} <span className="text-xs opacity-75">{fmt.number(k.count)}</span>
                  </Link>
                ))}
              </div>
            )}
          </nav>
        )}

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 lg:hidden">
          <Button variant="outline" onClick={() => setSheetOpen(true)} aria-haspopup="dialog">
            <SlidersHorizontal aria-hidden="true" />{t('shop.filter')}
            {filterCount > 0 && <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs text-primary-foreground">{fmt.number(filterCount)}</span>}
          </Button>
          {sortSelect('shop-sort-phone')}
        </div>

        {chips.length > 0 && (
          <div className="mb-5 flex flex-wrap items-center gap-2" aria-label={t('shop.filter')}>
            {chips.map((c) => (
              <button key={c.key} type="button" onClick={() => update(c.clear)} className="chip gap-2 bg-secondary" aria-label={t('shop.removeFilter', { label: c.label })}>
                {c.label}<X className="h-4 w-4" aria-hidden="true" />
              </button>
            ))}
            <button type="button" onClick={clearAll} className="inline-flex min-h-10 items-center px-2 text-sm font-semibold text-foreground underline underline-offset-4 hover:text-brand-ink">
              {t('shop.clearFilters')}
            </button>
          </div>
        )}

        <div className="lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-8">
          <aside className="hidden lg:block" aria-label={t('shop.filter')}>
            <div className="sticky top-24 space-y-6">
              {shopCategories.length > 0 && (
                <nav aria-label={t('shop.categoryNav')}>
                  <p className="mb-2 text-base font-semibold">{t('nav.categories')}</p>
                  <ul>
                    <li><Link to={inCategory('/shop')} aria-current={!selectedCat && !offersPage ? 'true' : undefined} className={sideLink(!selectedCat && !offersPage)}>{t('shop.all')}<span className="text-sm text-muted-foreground">{fmt.number(products.length)}</span></Link></li>
                    {shopCategories.map((c) => (
                      <li key={c.slug}>
                        <Link to={inCategory(categoryPath(c.slug))} aria-current={selectedCat === c.slug ? 'true' : undefined} className={sideLink(selectedCat === c.slug)}>{c.name}<span className="text-sm text-muted-foreground">{fmt.number(c.count)}</span></Link>
                        {openCat?.slug === c.slug && c.children.length > 0 && (
                          <ul className="ml-3 border-l border-border pl-1">
                            {c.children.map((k) => (
                              <li key={k.slug}><Link to={inCategory(categoryPath(k.slug))} aria-current={selectedCat === k.slug ? 'true' : undefined} className={sideLink(selectedCat === k.slug)}>{k.name}<span className="text-sm text-muted-foreground">{fmt.number(k.count)}</span></Link></li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                </nav>
              )}
              <FilterFields idPrefix="desk" inStock={inStockOnly} onStock={(v) => update({ stock: v ? '1' : null })} draft={draft} setDraft={setDraft} onApply={applyPrice} />
            </div>
          </aside>

          <div className="min-w-0">
            {isError ? (
              <StatusNotice tone="error" title={t('status.catalogTitle')} description={t('status.catalogDesc')}
                action={<Button onClick={() => void refetch()}>{t('common.retry')}</Button>} />
            ) : isLoading && fetchStatus === 'paused' ? (
              <StatusNotice title={t('status.offlineTitle')} description={t('status.offlineDesc')}
                action={<Button onClick={() => void refetch()}>{t('common.retry')}</Button>} />
            ) : isLoading ? (
              <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4" aria-hidden="true">
                {Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton aspect-[3/4] rounded-card" />)}
              </div>
            ) : (
              <ProductGrid
                products={filtered}
                pageSize={PAGE_SIZE}
                listId={listId}
                listName={listName}
                paginationStyle={paginationStyle}
                page={page}
                onPageChange={(p) => update({ page: p > 1 ? String(p) : null }, true)}
                gridClassName="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4"
                headingAs="h2"
                priorityCount={4}
                emptyTitle={t('shop.noProducts')}
                emptyDescription={t('shop.noProductsDesc')}
                emptyAction={chips.length > 0 ? <Button variant="outline" onClick={clearAll}>{t('shop.clearFilters')}</Button> : undefined}
              />
            )}
          </div>
        </div>
      </div>

      {sheetOpen && (
        <div className="fixed inset-0 z-[70] lg:hidden">
          <div className="absolute inset-0 bg-foreground/50" onClick={() => setSheetOpen(false)} aria-hidden="true" />
          <div ref={sheetRef} role="dialog" aria-modal="true" aria-labelledby="shop-filter-title"
            className="absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col rounded-t-xl bg-background shadow-overlay animate-in slide-in-from-bottom-6 duration-200">
            <div className="flex items-center justify-between border-b border-border px-4 py-2">
              <h2 id="shop-filter-title" className="text-lg font-semibold">{t('shop.filter')}</h2>
              <button type="button" onClick={() => setSheetOpen(false)} className="inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-secondary" aria-label={t('common.close')}>
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="overflow-y-auto px-4 py-5">
              <FilterFields idPrefix="sheet" inStock={inStockOnly} onStock={(v) => update({ stock: v ? '1' : null })} draft={draft} setDraft={setDraft} onApply={applyPrice} />
            </div>
            <div className="flex gap-3 border-t border-border px-4 pt-3 pb-[max(env(safe-area-inset-bottom),12px)]">
              <Button variant="outline" className="flex-1" onClick={() => { update({ stock: null, min: null, max: null }); }}>{t('shop.reset')}</Button>
              <Button className="flex-1" onClick={() => setSheetOpen(false)}>{t('shop.showProducts', { count: fmt.number(filtered.length) })}</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
