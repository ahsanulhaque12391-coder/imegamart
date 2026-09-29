import { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Save, Plus, Trash2, Star, X, Loader2, GripVertical, Eye, EyeOff, LayoutGrid, ScrollText, Hash } from 'lucide-react';
import ImageUpload from '@/components/ui/image-upload';
import { getSettings, saveSetting, invalidateSettingsCache, uploadImage } from '@/services/api';
import { toast } from 'sonner';
import type { Review, HeroSlide, PromoBanner } from '@/types';
import { defaultPromoBanners, mergePromoBanners } from '@/lib/promoBanners';
import { defaultHomeSections, type HomeSectionConfig, type SectionFilterType } from '@/lib/siteSettings';
import { useSiteSettings, persistSiteSettings } from '@/lib/siteSettings';
import { loadSettings, defaultHeroSlides, defaultTrustItems, defaultContact, defaultDelivery, defaultFlash, ICON_SUGGESTIONS, FILTER_OPTIONS } from "./shared";

export default function PromoBannerManager() {
  const [banners, setBanners] = useState<PromoBanner[]>(defaultPromoBanners);
  const [saving, setSaving] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    (async () => {
      try {
        const s = await loadSettings();
        setBanners(mergePromoBanners(s.promo_banners));
      } catch {
        setBanners(defaultPromoBanners);
      }
    })();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveSetting('promo_banners', JSON.stringify(banners));
    } catch (e) { if (import.meta.env.DEV) console.error('[Content] Save promo_banners failed:', e); toast.error('ব্যানার সেভ ব্যর্থ হয়েছে'); }
    invalidateSettingsCache();
    queryClient.invalidateQueries({ queryKey: ['promoBanners'] });
    queryClient.invalidateQueries({ queryKey: ['settings'] });
    setSaving(false);
    toast.success('প্রোমো ব্যানার সেভ হয়েছে');
  };

  const addBanner = () => {
    const newBanner: PromoBanner = {
      id: `promo-${Date.now()}`,
      image: '',
      alt: 'নতুন ব্যানার',
      eyebrow: '',
      title: 'নতুন ব্যানার',
      subtitle: 'বিবরণ লিখুন',
      ctaText: 'Shop Now',
      ctaLink: '/shop',
      isActive: true,
    };
    setBanners(prev => [...prev, newBanner]);
    setEditId(newBanner.id);
  };

  const removeBanner = (id: string) => {
    setBanners(prev => prev.filter(b => b.id !== id));
  };

  const updateBanner = (id: string, field: string, value: unknown) => {
    setBanners(prev => prev.map(b => b.id === id ? { ...b, [field]: value } as typeof b : b));
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">হোমপেজের promo banner ম্যানেজ করুন। নতুন যোগ করুন, মুছুন বা এডিট করুন।</p>
        <Button size="sm" onClick={addBanner}><Plus className="w-3.5 h-3.5 mr-1" /> নতুন ব্যানার</Button>
      </div>
      {banners.map((banner) => (
        <div key={banner.id} className="border rounded-lg p-3 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex-1">
              <p className="text-sm font-medium">{banner.title}</p>
              <p className="text-xs text-muted-foreground">{banner.subtitle}</p>
            </div>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs">
                <input type="checkbox" checked={banner.isActive} onChange={e => updateBanner(banner.id, 'isActive', e.target.checked)} className="rounded" />
                Active
              </label>
              <button onClick={() => setEditId(editId === banner.id ? null : banner.id)} className="p-1 text-muted-foreground hover:text-primary rounded">
                <Save className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => removeBanner(banner.id)} aria-label="ব্যানার মুছুন" className="p-1.5 text-muted-foreground hover:text-destructive rounded">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
          {banner.image && (
            <div className="overflow-hidden rounded-lg border">
              <img src={banner.image} alt={banner.alt} className="h-28 w-full object-cover" loading="lazy" />
            </div>
          )}
          {editId === banner.id && (
            <div className="space-y-2 pt-2 border-t">
              <input value={banner.title} onChange={e => updateBanner(banner.id, 'title', e.target.value)}
                className="w-full px-3 py-2 text-sm border rounded-lg" placeholder="Title" />
              <input value={banner.subtitle} onChange={e => updateBanner(banner.id, 'subtitle', e.target.value)}
                className="w-full px-3 py-2 text-sm border rounded-lg" placeholder="Subtitle" />
              <input value={banner.eyebrow || ''} onChange={e => updateBanner(banner.id, 'eyebrow', e.target.value)}
                className="w-full px-3 py-2 text-sm border rounded-lg" placeholder="Eyebrow text (e.g. সীমিত সময়)" />
              <div className="grid grid-cols-2 gap-2">
                <input value={banner.ctaText} onChange={e => updateBanner(banner.id, 'ctaText', e.target.value)}
                  className="w-full px-3 py-2 text-sm border rounded-lg" placeholder="CTA Text" />
                <input value={banner.ctaLink} onChange={e => updateBanner(banner.id, 'ctaLink', e.target.value)}
                  className="w-full px-3 py-2 text-sm border rounded-lg" placeholder="CTA Link" />
              </div>
              <input value={banner.alt} onChange={e => updateBanner(banner.id, 'alt', e.target.value)}
                className="w-full px-3 py-2 text-sm border rounded-lg" placeholder="Alt text" />
              <ImageUpload
                compact
                value={banner.image}
                onUpload={({ url }) => updateBanner(banner.id, 'image', url)}
                optimizeOptions={{ maxWidth: 1920, maxSizeMB: 2, quality: 0.95 }}
                label="ব্যানার ছবি আপলোড"
              />
            </div>
          )}
        </div>
      ))}
      {banners.length === 0 && <p className="text-sm text-muted-foreground text-center py-6">কোনো ব্যানার নেই। নতুন যোগ করুন।</p>}
      <Button size="sm" onClick={handleSave} disabled={saving}>
        {saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
        <Save className="w-4 h-4 mr-1" /> Save Changes
      </Button>
    </div>
  );
}

// ─── Hero Manager ───

