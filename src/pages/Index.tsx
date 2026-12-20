import { lazy, Suspense, useMemo } from 'react';
import { Helmet } from 'react-helmet-async';
import { useProducts } from '@/hooks/useProducts';
import { useFlashSaleConfig } from '@/hooks/useSettings';
import LazySection from '@/components/ui/lazy-section';
import { useSectionManager } from '@/hooks/useSectionManager';
import type { Product } from '@/types';
import type { HomeSectionConfig, SectionFilterType } from '@/lib/siteSettings';
import { useShareImage } from '@/lib/shareImage';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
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
      <m.WebsiteJsonLd name="I Mega Mart" url={SITE_ORIGIN}description="Baby walkers, bouncers and kids' toys in Bangladesh. Cash on delivery nationwide." />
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
  const shareImage = useShareImage();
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
    for (const s of visibleSections) {
      out.set(s.id, s.categorySlug ? products.filter(p => p.categorySlug === s.categorySlug) : filterProducts(products, s.filter));
    }
    return out;
  }, [visibleSections, products]);

  const renderSection = (section: HomeSectionConfig, idx: number) => {
    const list = sectionProducts.get(section.id) ?? [];
    const showAllLink = section.categorySlug ? `/shop?cat=${encodeURIComponent(section.categorySlug)}` : '/shop';
    return (
      <>
        <div className={`relative ${!section.visible ? 'opacity-50' : ''}`}>
          {isAdmin && (
            <div className="container flex items-center justify-end pt-6">
              <Suspense fallback={null}><InlineSectionControls section={section} onUpdate={updateSection} onDelete={deleteSection} onDuplicate={duplicateSection} /></Suspense>
            </div>
          )}
          {/* Shoppers never see an empty section (ProductSection returns null), so
              without this the admin stares at a section that silently "does not
              work". Say why it is empty and where to fix it. */}
          {isAdmin && list.length === 0 && (
            <div className="container pt-2">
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
        <meta name="description" content="Buy baby walkers, musical bouncers and kids' toys online in Bangladesh at I Mega Mart. Cash on delivery, 7-day returns and delivery nationwide." />
        <link rel="canonical" href={SITE_ORIGIN} />
        <meta property="og:title" content="Baby Walker, Bouncer & Kids Toys in Bangladesh | I Mega Mart" />
        <meta property="og:description" content="Baby walkers, bouncers and kids' toys in Bangladesh. Cash on delivery nationwide." />
        <meta property="og:url" content={SITE_ORIGIN} />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="I Mega Mart" />
        <meta property="og:image" content={shareImage} />
        <meta property="og:image:alt" content="I Mega Mart online shop" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="Baby Walker, Bouncer & Kids Toys in Bangladesh | I Mega Mart" />
        <meta name="twitter:description" content="Baby walkers, bouncers and kids' toys in Bangladesh. Cash on delivery nationwide." />
        <meta name="twitter:image" content={shareImage} />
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
          {isLoading ? (
            <section className="container section" aria-hidden="true">
              <div className="skeleton mb-5 h-8 w-56" />
              <div className="grid grid-cols-2 gap-3 md:grid-cols-2 md:gap-4">
                {[0,1,2,3].map(i => <div key={i} className="skeleton aspect-[3/4] rounded-card md:aspect-[5/2]" />)}
              </div>
            </section>
          ) : <TrendingBlock products={products} />}
          {/* Offer and sections render together once both sources settle: the offer decides
              which products the sections de-duplicate, and appearing later would shift them. */}
          {!isLoading && !flashPending && flashLive && flashProducts.length > 0 && (<LazySection minHeight="320px"><FlashSale config={flash} products={flashProducts} /></LazySection>)}
          {/* The countdown block vanishing when the end date passes looks like a bug
              to the owner; say what happened, admin-only. */}
          {isAdmin && !isLoading && !flashPending && !flashLive && products.some(p => p.isFlashSale) && (
            <div className="container pt-4">
              <p className="rounded-card border border-dashed border-warning/60 bg-warning/10 px-4 py-4 text-sm text-muted-foreground">
                The <strong>Flash Sale block</strong> is hidden: its end date has passed (or it is switched off).
                Your Flash Sale–ticked products are unaffected — set a new end date in Admin → Content → Flash Sale to bring the block back.
              </p>
            </div>
          )}

          {isLoading || flashPending ? (
            <div className="container section" aria-hidden="true">
              <div className="skeleton mb-5 h-7 w-44" />
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-5">
                {[0, 1, 2, 3, 4].map(i => <div key={i} className="skeleton aspect-[3/4] rounded-card" />)}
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

          <LazySection minHeight="1px"><CustomerReviews /></LazySection>
        </>
      )}
    </>
  );
}
