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

export default function DeliveryManager() {
  const [charges, setCharges] = useState(defaultDelivery);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const s = await loadSettings();
        if (s.delivery_charges) {
          const parsed = typeof s.delivery_charges === 'string' ? JSON.parse(s.delivery_charges) : s.delivery_charges;
          if (parsed && parsed.insideDhaka !== undefined) setCharges(parsed);
        }
      } catch (e) { if (import.meta.env.DEV) console.error('[Content] API save error:', e); }
    })();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try { await saveSetting('delivery_charges', JSON.stringify(charges)); } catch (e) { if (import.meta.env.DEV) console.error('[Content] API save error:', e); setSaving(false); toast.error('Could not save. Check your connection or sign in again.'); return; }
    localStorage.setItem('imegamart_delivery_charges', JSON.stringify(charges));
    invalidateSettingsCache();
    setSaving(false);
    toast.success('Delivery charges saved');
  };

  return (
    <div className="space-y-3">
      <div><label className="text-sm font-medium mb-1 block">Inside Dhaka (৳)</label><input aria-label="Inside Dhaka (৳)" type="number" value={charges.insideDhaka} onChange={e => setCharges(p => ({ ...p, insideDhaka: parseInt(e.target.value) || 0 }))} className="w-full px-3 py-2 text-sm border rounded-lg" /></div>
      <div><label className="text-sm font-medium mb-1 block">Outside Dhaka (৳)</label><input aria-label="Outside Dhaka (৳)" type="number" value={charges.outsideDhaka} onChange={e => setCharges(p => ({ ...p, outsideDhaka: parseInt(e.target.value) || 0 }))} className="w-full px-3 py-2 text-sm border rounded-lg" /></div>
      <div><label className="text-sm font-medium mb-1 block">Free Delivery Min Amount (৳)</label><input aria-label="Free Delivery Min Amount (৳)" type="number" value={charges.freeDeliveryMinAmount || ''} onChange={e => setCharges(p => ({ ...p, freeDeliveryMinAmount: parseInt(e.target.value) || undefined }))} className="w-full px-3 py-2 text-sm border rounded-lg" /></div>
      <Button size="sm" onClick={handleSave} disabled={saving}>
        {saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
        <Save className="w-4 h-4 mr-1" /> Save
      </Button>
    </div>
  );
}

// ─── Flash Sale Manager ───

