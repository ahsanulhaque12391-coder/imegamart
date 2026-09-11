import { useState } from "react";
import PromoBannerManager from "./content/PromoBannerManager";
import HeroManager from "./content/HeroManager";
import TrustBarManager from "./content/TrustBarManager";
import SectionsManager from "./content/SectionsManager";
import ContactManager from "./content/ContactManager";
import DeliveryManager from "./content/DeliveryManager";
import FlashSaleManager from "./content/FlashSaleManager";
import ReviewsManager from "./content/ReviewsManager";

export default function AdminContent() {
  const [activeTab, setActiveTab] = useState<'hero' | 'promo' | 'trust' | 'sections' | 'contact' | 'delivery' | 'flash' | 'reviews'>('hero');

  const tabs = [
    { key: 'hero' as const, label: '🖼 Hero Slides' },
    { key: 'promo' as const, label: '📢 Promo Banners' },
    { key: 'trust' as const, label: '🛡 Trust Bar' },
    { key: 'sections' as const, label: '📋 Sections' },
    { key: 'contact' as const, label: '📞 Contact' },
    { key: 'delivery' as const, label: '🚚 Delivery' },
    { key: 'flash' as const, label: '⚡ Flash Sale' },
    { key: 'reviews' as const, label: '💬 Reviews' },
  ];

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-heading font-bold">Content Manager</h2>
      <div className="flex gap-1 overflow-x-auto scrollbar-hide border-b">
        {tabs.map(t => (
          <button key={t.key} onClick={() => setActiveTab(t.key)}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors shrink-0 ${activeTab === t.key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="bg-background border rounded-lg p-4">
        {activeTab === 'hero' && <HeroManager />}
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

// ─── Promo Banner Manager (Full CRUD) ───

