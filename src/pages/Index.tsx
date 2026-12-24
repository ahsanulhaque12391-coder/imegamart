import { lazy, Suspense, useMemo } from 'react';
import { Helmet } from 'react-helmet-async';
import { useProducts } from '@/hooks/useProducts';
import { useFlashSaleConfig } from '@/hooks/useSettings';
import LazySection from '@/components/ui/lazy-section';
import { useSectionManager } from '@/hooks/useSectionManager';
import type { Product } from '@/types';
import type { HomeSectionConfig, SectionFilterType } from '@/lib/siteSettings';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import { categoryPath } from '@/lib/storeLinks';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import Later from '@/components/common/Later';
import StatusNotice from '@/components/common/StatusNotice';
// Above the fold: imported eagerly so no Suspense placeholder swaps layout (CLS).
import HeroCarousel from '@/components/home/HeroCarousel';
import TrustBar from '@/components/home/TrustBar';
import CategorySlider from '@/components/home/CategorySlider';
import { isFlashSaleLive, liveFlashProducts } from '@/lib/offers';
import TrendingBlock from '@/components/home/TrendingBlock';

const CustomerReviews = lazy(() => import('@/components/home/CustomerReviews'));
// Below-fold sections: code loads when scrolled near, not in the initial bundle.
const FlashSale = lazy(() => import('@/components/home/FlashSale'));
const ProductSection = lazy(() => import('@/components/home/ProductSection'));
// Admin-only inline editor controls; shoppers never download them.
const InlineSectionControls = lazy(() => import('@/components/home/SectionEditor').then(m => ({ default: m.InlineSectionControls })));
const AddSectionButton = lazy(() => import('@/components/home/SectionEditor').then(m => ({ default: m.AddSectionButton })));
// Admin-only drag-to-reorder; shoppers never download @dnd-kit.
const SortableSections = lazy(() => import('@/components/home/SortableSections'));
const PromoBanners = lazy(() => import('@/components/home/PromoBanners'));
const JsonLdSection = lazy(() => import('@/components/seo/JsonLd').then(m => ({
  default: () => (
    <>
      <m.WebsiteJsonLd name="I Mega Mart" url={SITE_ORIGIN} description="Baby walkers, bouncers and kids toys in Bangladesh. Cash on delivery nationwide." />
      <m.OrganizationJsonLd />
    </>
  ),
})));

function filterProducts(products: Product[], filter: SectionFilterType): Product[] {
  switch (filter) {
    case 'featured': return products.filter(p => p.isFeatured);
    case 'trending': return products.filter(p => p.isTrending);
    case 'bestSeller': return products.filter(p => p.isBestSeller);
    case 'newArrival': return products.filter(p => p.isNewArrival);
    case 'flashSale': return liveFlashProducts(products);
    default: return products;
  }
}

export default function HomePage() {
  const { data: products = [], isError, isLoading, refetch } = useProducts();
  // `isPending` stays true until the offer settings have settled (loaded or failed).
  const { data: flash, isPending: flashPending } = useFlashSaleConfig();
  const { t } = useI18n();
  const { sections, isAdmin, updateSection, deleteSection, addSection, reorderSections, duplicateSection } = useSectionManager();

  const visibleSections = sections
    .filter(s => s.visible || isAdmin)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const handleMove = (oldIndex: number, newIndex: number) => {
    const ids = visibleSections.map(s => s.id);
    const reordered = [...ids];
    const [moved] = reordered.splice(oldIndex, 1);
    reordered.splice(newIndex, 0, moved);
    const hidden = sections.filter(s => !visibleSections.find(v => v.id === s.id)).map(s => s.id);
    void reorderSections([...reordered, ...hidden]);
  };

  const flashLive = isFlashSaleLive(flash);
  const flashProducts = useMemo(() => (flashLive ? liveFlashProducts(products) : []), [flashLive, products]);

  // A product shows in every section the admin ticked it for (a small catalogue
  // would otherwise leave every section after the first one empty).
  const sectionProducts = useMemo(() => {
    const out = new Map<string, Product[]>();
    // Top Selling carousel already rotates the first 8 trending-ticked
    // products; a Trending section repeating them looks broken (audit 2026-12-20).
    const topSellingIds = new Set(products.filter(p => p.isTrending).slice(0, 8).map(p => p.id));
    for (const s of visibleSections) {
      let list = s.categorySlug ? products.filter(p => p.categorySlug === s.categorySlug) : filterProducts(products, s.filter);
      if (s.filter === 'trending' && !s.categorySlug) {
        list = list.filter(p => !topSellingIds.has(p.id));
        if (list.length === 0) {
          // Fall back to other flagged/newest products, still excluding Top Selling.
          const rest = products.filter(p => !topSellingIds.has(p.id));
          list = rest.filter(p => p.isNewArrival || p.isFeatured || p.isBestSeller);
          if (list.length === 0) list = [...rest].sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
        }
      }
      out.set(s.id, list);
    }
    return out;
  }, [visibleSections, products]);

  const renderSection = (section: HomeSectionConfig, idx: number) => {
    const list = sectionProducts.get(section.id) ?? [];
    const showAllLink = section.categorySlug ? categoryPath(section.categorySlug) : '/shop';
    return (
      <>
        <div className={`relative ${!section.visible ? 'opacity-50' : ''}`}>
          {isAdmin && (
            <div className="mx-auto flex max-w-7xl items-center justify-end px-4 pt-6 sm:px-6 lg:px-8">
              <Suspense fallback={null}><InlineSectionControls section={section} onUpdate={updateSection} onDelete={deleteSection} onDuplicate={duplicateSection} /></Suspense>
            </div>
          )}
          {/* Shoppers never see an empty section (ProductSection returns null), so
              without this the admin stares at a section that silently "does not
              work". Say why it is empty and where to fix it. */}
          {isAdmin && list.length === 0 && (
            <div className="mx-auto max-w-7xl px-4 pt-2 sm:px-6 lg:px-8">
              <p className="rounded-card border border-dashed border-warning/60 bg-warning/10 px-4 py-5 text-sm text-muted-foreground">
                <strong>“{section.title}”</strong> is empty — no product matches{' '}
                {section.categorySlug ? <>category <strong>{section.categorySlug}</strong></> : <>the <strong>{section.filter}</strong> tick</>}.
                Tick it on products in Admin → Products. Shoppers don’t see empty sections.
                {section.filter === 'flashSale' && !section.categorySlug && ' Flash Sale products also need a product end date in the future (or none).'}
              </p>
            </div>
          )}
          <LazySection minHeight="420px">
          <ProductSection
            title={section.title}
            products={list}
            viewAllLink={showAllLink}
            scrollable={section.scrollable}
            hideShowAll={section.showAllButton === false}
            maxProducts={section.productCount}
            initialCount={section.initialCount}
            loadMoreCount={section.loadMoreCount}
            colsMobile={section.colsMobile}
            colsTablet={section.colsTablet}
            colsDesktop={section.colsDesktop}
            paginationMode={section.paginationMode}
          />
          </LazySection>
        </div>
        {idx === 0 && (
          <LazySection minHeight="clamp(149px, calc((100vw - 32px) / 3.85 + 56px), 412px)"><PromoBanners /></LazySection>
        )}
      </>
    );
  };

  return (
    <>
      <Helmet>
        <title>Baby Walker, Bouncer & Kids Toys in Bangladesh | I Mega Mart</title>
        <meta name="description" content="I Mega Mart (immbd.com) — buy baby walkers, musical bouncers and kids toys online in Bangladesh. Cash on delivery, 7-day returns and delivery nationwide." />
        <link rel="canonical" href={SITE_ORIGIN} />
        <meta property="og:title" content="Baby Walker, Bouncer & Kids Toys in Bangladesh | I Mega Mart" />
        <meta property="og:description" content="Baby walkers, bouncers and kids toys in Bangladesh. Cash on delivery nationwide." />
        <meta property="og:url" content={SITE_ORIGIN} />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="I Mega Mart" />
        <meta property="og:image" content={`${SITE_ORIGIN}/brand/og-image-v2.png`} />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta property="og:image:alt" content="I Mega Mart (immbd.com) — baby and kids products in Bangladesh, cash on delivery" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="Baby Walker, Bouncer & Kids Toys in Bangladesh | I Mega Mart" />
        <meta name="twitter:description" content="Baby walkers, bouncers and kids toys in Bangladesh. Cash on delivery nationwide." />
        <meta name="twitter:image" content={`${SITE_ORIGIN}/brand/og-image-v2.png`} />
      </Helmet>
      <Suspense fallback={null}><JsonLdSection /></Suspense>

      <h1 className="sr-only">{t('home.title')}</h1>
      <HeroCarousel />
      <TrustBar />

      {isError ? (
        <StatusNotice
          tone="error"
          title={t('status.catalogTitle')}
          description={t('status.catalogDesc')}
          action={<Button onClick={() => void refetch()}>{t('common.retry')}</Button>}
        />
      ) : (
        <>
          <CategorySlider />
          <Later>{isLoading ? (
            <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8" aria-hidden="true">
              <div className="skeleton mb-5 h-7 w-56" />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 lg:gap-5">
                {[0,1,2,3,4].map(i => <div key={i} className="skeleton aspect-[3/4] rounded-2xl" />)}
              </div>
            </section>
          ) : <TrendingBlock products={products} />}</Later>
          <Later>
          {/* Offer and sections render together once both sources settle: the offer decides
              which products the sections de-duplicate, and appearing later would shift them. */}
          {!isLoading && !flashPending && flashLive && flashProducts.length > 0 && (<LazySection minHeight="320px"><FlashSale config={flash} products={flashProducts} /></LazySection>)}
          {/* The countdown block vanishing when the end date passes looks like a bug
              to the owner; say what happened, admin-only. */}
          {isAdmin && !isLoading && !flashPending && !flashLive && products.some(p => p.isFlashSale) && (
            <div className="mx-auto max-w-7xl px-4 pt-4 sm:px-6 lg:px-8">
              <p className="rounded-card border border-dashed border-warning/60 bg-warning/10 px-4 py-4 text-sm text-muted-foreground">
                The <strong>Flash Sale block</strong> is hidden: its end date has passed (or it is switched off).
                Your Flash Sale–ticked products are unaffected — set a new end date in Admin → Content → Flash Sale to bring the block back.
              </p>
            </div>
          )}

          {isLoading || flashPending ? (
            <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8" aria-hidden="true">
              <div className="skeleton mb-5 h-7 w-44" />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 lg:gap-5">
                {[0, 1, 2, 3, 4].map(i => <div key={i} className="skeleton aspect-[3/4] rounded-2xl" />)}
              </div>
            </div>
          ) : isAdmin ? (
            <Suspense fallback={visibleSections.map((section, idx) => <div key={section.id}>{renderSection(section, idx)}</div>)}>
              <SortableSections ids={visibleSections.map(s => s.id)} onMove={handleMove}>
                {visibleSections.map((section, idx) => renderSection(section, idx))}
              </SortableSections>
            </Suspense>
          ) : (
            visibleSections.map((section, idx) => <div key={section.id}>{renderSection(section, idx)}</div>)
          )}

          {visibleSections.length === 0 && <LazySection minHeight="clamp(149px, calc((100vw - 32px) / 3.85 + 56px), 412px)"><PromoBanners /></LazySection>}
          {isAdmin && (<Suspense fallback={null}><AddSectionButton onAdd={addSection} /></Suspense>)}

          <TrustBar variant="mobile" />
          <LazySection minHeight="1px"><CustomerReviews /></LazySection>
          </Later>
        </>
      )}
    </>
  );
}
