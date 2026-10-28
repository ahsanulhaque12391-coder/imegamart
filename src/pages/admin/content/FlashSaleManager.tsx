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

export default function FlashSaleManager() {
  const [flash, setFlash] = useState(defaultFlash);
  const [saving, setSaving] = useState(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    (async () => {
      try {
        const s = await loadSettings();
        if (s.flash_sale) {
          const parsed = typeof s.flash_sale === 'string' ? JSON.parse(s.flash_sale) : s.flash_sale;
          if (parsed && parsed.title) setFlash(parsed);
        }
      } catch (e) { if (import.meta.env.DEV) console.error('[Content] API save error:', e); }
    })();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try { await saveSetting('flash_sale', JSON.stringify(flash)); } catch (e) { if (import.meta.env.DEV) console.error('[Content] API save error:', e); setSaving(false); toast.error('Could not save. Check your connection or sign in again.'); return; }
    localStorage.setItem('imegamart_flash_sale', JSON.stringify(flash));
    invalidateSettingsCache();
    queryClient.invalidateQueries({ queryKey: ['flashSale'] });
    queryClient.invalidateQueries({ queryKey: ['settings'] });
    setSaving(false);
    toast.success('Flash sale saved');
  };

  return (
    <div className="space-y-3">
      <div><label className="text-sm font-medium mb-1 block">Title</label><input aria-label="Title" value={flash.title} onChange={e => setFlash(p => ({ ...p, title: e.target.value }))} className="w-full px-3 py-2 text-sm border rounded-lg" /></div>
      <div><label className="text-sm font-medium mb-1 block">End Date</label><input aria-label="End Date" type="datetime-local" value={flash.endDate?.slice(0, 16) || ''} onChange={e => setFlash(p => ({ ...p, endDate: e.target.value }))} className="w-full px-3 py-2 text-sm border rounded-lg" /></div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={flash.isActive} onChange={e => setFlash(p => ({ ...p, isActive: e.target.checked }))} className="rounded" /> Active
      </label>
      <Button size="sm" onClick={handleSave} disabled={saving}>
        {saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
        <Save className="w-4 h-4 mr-1" /> Save
      </Button>
    </div>
  );
}

// ─── Reviews Manager ───

