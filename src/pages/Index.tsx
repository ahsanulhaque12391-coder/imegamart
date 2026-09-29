import { lazy, Suspense, useMemo } from 'react';
import { Helmet } from 'react-helmet-async';
import { useProducts } from '@/hooks/useProducts';
import { useFlashSaleConfig } from '@/hooks/useSettings';
import LazySection from '@/components/ui/lazy-section';
import { useSectionManager, InlineSectionControls, AddSectionButton, SortableSection } from '@/components/home/SectionEditor';
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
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
import FlashSale from '@/components/home/FlashSale';
import { isFlashSaleLive, liveFlashProducts } from '@/lib/offers';
import ProductSection from '@/components/home/ProductSection';

const CustomerReviews = lazy(() => import('@/components/home/CustomerReviews'));
const PromoBanners = lazy(() => import('@/components/home/PromoBanners'));
const SupportLinks = lazy(() => import('@/components/home/SupportLinks'));
const JsonLdSection = lazy(() => import('@/components/seo/JsonLd').then(m => ({
  default: () => (
    <>
      <m.WebsiteJsonLd name="I Mega Mart" url={SITE_ORIGIN}description="বাংলাদেশের বিশ্বস্ত অনলাইন শপ" />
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

/** How many products a section can put on screen initially (used for de-duplication). */
function sectionCapacity(s: HomeSectionConfig): number {
  if (s.productCount) return s.productCount;
  return s.scrollable ? 12 : (s.initialCount ?? Math.min(s.colsDesktop ?? 5, 5) * 2);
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

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const ids = visibleSections.map(s => s.id);
    const oldIndex = ids.indexOf(String(active.id));
    const newIndex = ids.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;
    const reordered = [...ids];
    const [moved] = reordered.splice(oldIndex, 1);
    reordered.splice(newIndex, 0, moved);
    const hidden = sections.filter(s => !visibleSections.find(v => v.id === s.id)).map(s => s.id);
    void reorderSections([...reordered, ...hidden]);
  };

  const flashLive = isFlashSaleLive(flash);
  const flashProducts = useMemo(() => (flashLive ? liveFlashProducts(products) : []), [flashLive, products]);

  // Each product appears once on the homepage: the offer first, then sections in order.
  const sectionProducts = useMemo(() => {
    const shown = new Set(flashProducts.map(p => p.id));
    const out = new Map<string, Product[]>();
    for (const s of visibleSections) {
      const base = s.categorySlug ? products.filter(p => p.categorySlug === s.categorySlug) : filterProducts(products, s.filter);
      const unique = base.filter(p => !shown.has(p.id));
      unique.slice(0, sectionCapacity(s)).forEach(p => shown.add(p.id));
      out.set(s.id, unique);
    }
    return out;
  }, [visibleSections, products, flashProducts]);

  const renderSection = (section: HomeSectionConfig, idx: number) => {
    const list = sectionProducts.get(section.id) ?? [];
    const showAllLink = section.categorySlug ? `/shop?cat=${encodeURIComponent(section.categorySlug)}` : '/shop';
    return (
      <>
        <div className={`relative ${!section.visible ? 'opacity-50' : ''}`}>
          {isAdmin && (
            <div className="container flex items-center justify-end pt-6">
              <InlineSectionControls section={section} onUpdate={updateSection} onDelete={deleteSection} onDuplicate={duplicateSection} />
            </div>
          )}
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
        </div>
        {idx === 0 && (
          <LazySection minHeight="1px"><PromoBanners /></LazySection>
        )}
      </>
    );
  };

  return (
    <>
      <Helmet>
        <title>I Mega Mart — বাংলাদেশের সেরা অনলাইন শপ | ক্যাশ অন ডেলিভারি</title>
        <meta name="description" content="বাংলাদেশের বিশ্বস্ত অনলাইন শপ। সেরা দামে পণ্য কিনুন, ক্যাশ অন ডেলিভারি, দ্রুত ডেলিভারি। ইলেকট্রনিক্স, ফ্যাশন, হোম।" />
        <link rel="canonical" href={SITE_ORIGIN} />
        <meta property="og:title" content="I Mega Mart — বাংলাদেশের সেরা অনলাইন শপ" />
        <meta property="og:description" content="বাংলাদেশের বিশ্বস্ত অনলাইন শপ। সেরা দামে পণ্য কিনুন।" />
        <meta property="og:url" content={SITE_ORIGIN} />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="I Mega Mart" />
        <meta property="og:image" content={shareImage} />
        <meta property="og:image:alt" content="I Mega Mart অনলাইন শপ" />
        <meta name="twitter:card" content="summary" />
        <meta name="twitter:title" content="I Mega Mart — বাংলাদেশের সেরা অনলাইন শপ" />
        <meta name="twitter:description" content="বাংলাদেশের বিশ্বস্ত অনলাইন শপ। সেরা দামে পণ্য কিনুন।" />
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
          {/* Offer and sections render together once both sources settle: the offer decides
              which products the sections de-duplicate, and appearing later would shift them. */}
          {!isLoading && !flashPending && flashLive && flashProducts.length > 0 && <FlashSale config={flash} products={flashProducts} />}

          {isLoading || flashPending ? (
            <div className="container section" aria-hidden="true">
              <div className="skeleton mb-5 h-7 w-44" />
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-5">
                {[0, 1, 2, 3, 4].map(i => <div key={i} className="skeleton aspect-[3/4] rounded-xl" />)}
              </div>
            </div>
          ) : isAdmin ? (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={visibleSections.map(s => s.id)} strategy={verticalListSortingStrategy}>
                {visibleSections.map((section, idx) => (
                  <SortableSection key={section.id} id={section.id}>{renderSection(section, idx)}</SortableSection>
                ))}
              </SortableContext>
            </DndContext>
          ) : (
            visibleSections.map((section, idx) => <div key={section.id}>{renderSection(section, idx)}</div>)
          )}

          {visibleSections.length === 0 && <LazySection minHeight="1px"><PromoBanners /></LazySection>}
          {isAdmin && <AddSectionButton onAdd={addSection} />}

          <LazySection minHeight="240px"><CustomerReviews /></LazySection>
        </>
      )}

      <LazySection minHeight="200px"><SupportLinks /></LazySection>
    </>
  );
}
