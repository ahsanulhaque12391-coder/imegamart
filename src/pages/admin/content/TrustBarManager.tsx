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

export default function TrustBarManager() {
  const [items, setItems] = useState(defaultTrustItems);
  const [saving, setSaving] = useState(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    (async () => {
      try {
        const s = await loadSettings();
        if (s.trust_bar) {
          const parsed = typeof s.trust_bar === 'string' ? JSON.parse(s.trust_bar) : s.trust_bar;
          if (Array.isArray(parsed) && parsed.length) setItems(parsed);
        }
      } catch (e) { if (import.meta.env.DEV) console.error('[Content] API save error:', e); }
    })();
  }, []);

  const addItem = () => {
    setItems(prev => [...prev, { icon: 'Star', text: '' }]);
  };

  const removeItem = (idx: number) => {
    setItems(prev => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    setSaving(true);
    try { await saveSetting('trust_bar', JSON.stringify(items)); } catch (e) { if (import.meta.env.DEV) console.error('[Content] API save error:', e); setSaving(false); toast.error('Could not save. Check your connection or sign in again.'); return; }
    localStorage.setItem('imegamart_trust_bar', JSON.stringify(items));
    invalidateSettingsCache();
    queryClient.invalidateQueries({ queryKey: ['trustBar'] });
    queryClient.invalidateQueries({ queryKey: ['settings'] });
    setSaving(false);
    toast.success('Trust bar saved');
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">Trust bar items — shown under the hero. Edit icons and text, add or delete.</p>
        <Button size="sm" onClick={addItem}><Plus className="w-3.5 h-3.5 mr-1" /> New</Button>
      </div>
      {items.map((item, i) => (
        <div key={i} className="flex items-center gap-2">
          <GripVertical className="w-4 h-4 text-muted-foreground/50 shrink-0" />
          <div className="relative flex-shrink-0">
            <select
              value={item.icon}
              onChange={e => setItems(prev => prev.map((it, idx) => idx === i ? { ...it, icon: e.target.value } : it))}
              className="px-3 py-2 text-sm border rounded-lg bg-background w-[130px] focus:outline-none focus:ring-1 focus:ring-primary"
            >
              {ICON_SUGGESTIONS.map(ic => (
                <option key={ic} value={ic}>{ic}</option>
              ))}
            </select>
          </div>
          <input
            value={item.text}
            onChange={e => setItems(prev => prev.map((it, idx) => idx === i ? { ...it, text: e.target.value } : it))}
            className="flex-1 px-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary"
            placeholder="Text"
          />
          <button onClick={() => removeItem(i)} className="p-1.5 text-muted-foreground hover:text-destructive rounded hover:bg-destructive/10">
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      ))}
      {items.length === 0 && <p className="text-sm text-muted-foreground text-center py-4">No items. Add one.</p>}
      <Button size="sm" onClick={handleSave} disabled={saving}>
        {saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
        <Save className="w-4 h-4 mr-1" /> Save
      </Button>
    </div>
  );
}

// ─── Homepage Sections Manager (Full CMS) ───

