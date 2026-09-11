import { lazy, Suspense } from 'react';
import { Helmet } from 'react-helmet-async';
import { useProducts } from '@/hooks/useProducts';
import LazySection from '@/components/ui/lazy-section';
import { useSectionManager, InlineSectionControls, AddSectionButton, SortableSection } from '@/components/home/SectionEditor';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import type { Product } from '@/types';
import type { SectionFilterType } from '@/lib/siteSettings';
import { useShareImage } from '@/lib/shareImage';

// Lazy-load ALL visual home components
const HeroCarousel = lazy(() => import('@/components/home/HeroCarousel'));
const TrustBar = lazy(() => import('@/components/home/TrustBar'));
const CategorySlider = lazy(() => import('@/components/home/CategorySlider'));
const FlashSale = lazy(() => import('@/components/home/FlashSale'));
const ProductSection = lazy(() => import('@/components/home/ProductSection'));
const CustomerReviews = lazy(() => import('@/components/home/CustomerReviews'));
const Newsletter = lazy(() => import('@/components/home/Newsletter'));
const PromoBanners = lazy(() => import('@/components/home/PromoBanners'));
const WhyChooseUs = lazy(() => import('@/components/home/WhyChooseUs'));
const JsonLdSection = lazy(() => import('@/components/seo/JsonLd').then(m => ({
  default: () => (
    <>
      <m.WebsiteJsonLd name="I Mega Mart" url="https://imegamartbd.com" description="বাংলাদেশের বিশ্বস্ত অনলাইন শপ" />
      <m.OrganizationJsonLd />
    </>
  )
})));

const HeroFallback = () => <div className="w-full aspect-[21/9] bg-secondary/30 animate-pulse" />;

function filterProducts(products: Product[], filter: SectionFilterType): Product[] {
  switch (filter) {
    case 'featured': return products.filter(p => p.isFeatured);
    case 'trending': return products.filter(p => p.isTrending);
    case 'bestSeller': return products.filter(p => p.isBestSeller);
    case 'newArrival': return products.filter(p => p.isNewArrival);
    case 'flashSale': return products.filter(p => p.isFlashSale);
    case 'all': return products;
    default: return products;
  }
}

export default function HomePage() {
  const { data: products = [] } = useProducts();
  const shareImage = useShareImage();
  const { sections, isAdmin, updateSection, deleteSection, addSection, reorderSections, duplicateSection } = useSectionManager();

  const visibleSections = sections
    .filter(s => s.visible || isAdmin)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  // dnd-kit sensors — pointer requires a small move so clicks on inner buttons still work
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
    // Merge with hidden sections (they keep their relative order at the end)
    const hidden = sections.filter(s => !visibleSections.find(v => v.id === s.id)).map(s => s.id);
    void reorderSections([...reordered, ...hidden]);
  };

  const renderSectionBody = (section: typeof visibleSections[number], idx: number) => {
    const baseProducts = section.categorySlug
      ? products.filter(p => p.categorySlug === section.categorySlug)
      : filterProducts(products, section.filter);
    const showPromoBanner = idx === 1;
    const showAllLink = section.categorySlug
      ? `/shop?cat=${encodeURIComponent(section.categorySlug)}`
      : '/shop';
    return (
      <>
        {showPromoBanner && (
          <LazySection minHeight="200px">
            <PromoBanners />
          </LazySection>
        )}
        <LazySection minHeight="400px">
          <div className={`group/sortable relative ${!section.visible ? 'opacity-50' : ''}`}>
            {isAdmin && (
              <div className="container pt-6 -mb-6 flex items-center justify-end">
                <InlineSectionControls
                  section={section}
                  onUpdate={updateSection}
                  onDelete={deleteSection}
                  onDuplicate={duplicateSection}
                />
              </div>
            )}
            <ProductSection
              title={section.title}
              products={baseProducts}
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
        </LazySection>
      </>
    );
  };

  return (
    <>
      <Helmet>
        <title>I Mega Mart — বাংলাদেশের সেরা অনলাইন শপ | ক্যাশ অন ডেলিভারি</title>
        <meta name="description" content="বাংলাদেশের বিশ্বস্ত অনলাইন শপ। সেরা দামে পণ্য কিনুন, ক্যাশ অন ডেলিভারি, দ্রুত ডেলিভারি। ইলেকট্রনিক্স, ফ্যাশন, হোম।" />
        <link rel="canonical" href="https://imegamartbd.com" />
        <meta property="og:title" content="I Mega Mart — বাংলাদেশের সেরা অনলাইন শপ" />
        <meta property="og:description" content="বাংলাদেশের বিশ্বস্ত অনলাইন শপ। সেরা দামে পণ্য কিনুন।" />
        <meta property="og:url" content="https://imegamartbd.com" />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="I Mega Mart" />
        <meta property="og:image" content={shareImage} />
        <meta property="og:image:alt" content="I Mega Mart অনলাইন শপ" />
        <meta name="twitter:card" content="summary" />
        <meta name="twitter:title" content="I Mega Mart — বাংলাদেশের সেরা অনলাইন শপ" />
        <meta name="twitter:description" content="বাংলাদেশের বিশ্বস্ত অনলাইন শপ। সেরা দামে পণ্য কিনুন।" />
        <meta name="twitter:image" content={shareImage} />
      </Helmet>
      <Suspense fallback={null}>
        <JsonLdSection />
      </Suspense>

      <div>
        <Suspense fallback={<HeroFallback />}>
          <HeroCarousel />
        </Suspense>
        <Suspense fallback={<div className="h-12 bg-secondary/20 animate-pulse" />}>
          <TrustBar />
        </Suspense>
        <Suspense fallback={<div className="h-24 bg-secondary/10 animate-pulse" />}>
          <CategorySlider />
        </Suspense>

        <LazySection minHeight="300px">
          <FlashSale />
        </LazySection>

        {isAdmin ? (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={visibleSections.map(s => s.id)} strategy={verticalListSortingStrategy}>
              {visibleSections.map((section, idx) => (
                <SortableSection key={section.id} id={section.id}>
                  {renderSectionBody(section, idx)}
                </SortableSection>
              ))}
            </SortableContext>
          </DndContext>
        ) : (
          visibleSections.map((section, idx) => (
            <div key={section.id}>{renderSectionBody(section, idx)}</div>
          ))
        )}

        {visibleSections.length < 2 && (
          <LazySection minHeight="200px">
            <PromoBanners />
          </LazySection>
        )}

        {isAdmin && <AddSectionButton onAdd={addSection} />}

        <LazySection minHeight="300px">
          <WhyChooseUs />
        </LazySection>

        <LazySection minHeight="200px">
          <CustomerReviews />
        </LazySection>

        <LazySection minHeight="200px">
          <Newsletter />
        </LazySection>
      </div>
    </>
  );
}
