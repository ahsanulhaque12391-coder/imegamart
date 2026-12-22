import { useState } from "react";
import PromoBannerManager from "./content/PromoBannerManager";
import HeroManager from "./content/HeroManager";
import TrustBarManager from "./content/TrustBarManager";
import SectionsManager from "./content/SectionsManager";
import ContactManager from "./content/ContactManager";
import DeliveryManager from "./content/DeliveryManager";
import FlashSaleManager from "./content/FlashSaleManager";
import ReviewsManager from "./content/ReviewsManager";
import { HeroTilesManager, HotOfferManager } from "./content/HomepageExtrasManager";

type TabKey = 'hero' | 'tiles' | 'hot' | 'promo' | 'trust' | 'sections' | 'contact' | 'delivery' | 'flash' | 'reviews';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'hero', label: 'Hero Slides' },
  { key: 'tiles', label: 'Hero Tiles' },
  { key: 'hot', label: 'Hot Offer' },
  { key: 'flash', label: 'Flash Sale' },
  { key: 'promo', label: 'Promo Banners' },
  { key: 'trust', label: 'Trust Bar' },
  { key: 'sections', label: 'Sections' },
  { key: 'contact', label: 'Contact' },
  { key: 'delivery', label: 'Delivery' },
  { key: 'reviews', label: 'Reviews' },
];

export default function AdminContent() {
  const [activeTab, setActiveTab] = useState<TabKey>('hero');

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4">
      <div>
        <h2 className="font-heading text-xl font-bold tracking-tight sm:text-2xl">
          <span className="text-foreground">Content</span>{' '}
          <span className="text-primary">Manager</span>
        </h2>
        <p className="mt-0.5 text-[13px] text-muted-foreground">Homepage hero, tiles, Hot Offer, flash sale, sections — everything the new storefront shows.</p>
      </div>
      <div className="-mx-4 overflow-x-auto px-4 pb-1 scrollbar-hide sm:mx-0 sm:px-0" role="tablist" aria-label="Content sections">
        <div className="flex w-max gap-1.5 rounded-full border border-gray-100 bg-white p-1.5 shadow-[0_1px_4px_rgba(15,23,42,0.05)]">
          {TABS.map(t => (
            <button key={t.key} type="button" role="tab" aria-selected={activeTab === t.key} onClick={() => setActiveTab(t.key)}
              className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-[13px] font-semibold transition-colors ${
                activeTab === t.key
                  ? 'bg-gradient-to-r from-[#a8131e] to-primary text-white shadow-[0_6px_16px_-4px_rgba(215,26,40,.45)]'
                  : 'text-gray-600 hover:bg-[#fdeef0] hover:text-primary'
              }`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="rounded-3xl border border-gray-100 bg-white p-4 shadow-[0_1px_4px_rgba(15,23,42,0.05)] sm:p-6">
        {activeTab === 'hero' && <HeroManager />}
        {activeTab === 'tiles' && <HeroTilesManager />}
        {activeTab === 'hot' && <HotOfferManager />}
        {activeTab === 'promo' && <PromoBannerManager />}
        {activeTab === 'trust' && <TrustBarManager />}
        {activeTab === 'sections' && <SectionsManager />}
        {activeTab === 'contact' && <ContactManager />}
        {activeTab === 'delivery' && <DeliveryManager />}
        {activeTab === 'flash' && <FlashSaleManager />}
        {activeTab === 'reviews' && <ReviewsManager />}
      </div>
    </div>
  );
}
