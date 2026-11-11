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

export default function ContactManager() {
  const [info, setInfo] = useState(defaultContact);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const s = await loadSettings();
        if (s.contact_info) {
          const parsed = typeof s.contact_info === 'string' ? JSON.parse(s.contact_info) : s.contact_info;
          if (parsed && parsed.phone) setInfo({ ...defaultContact, ...parsed });
        }
      } catch (e) { if (import.meta.env.DEV) console.error('[Content] API save error:', e); }
    })();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try { await saveSetting('contact_info', JSON.stringify(info)); } catch (e) { if (import.meta.env.DEV) console.error('[Content] API save error:', e); setSaving(false); toast.error('Could not save. Check your connection or sign in again.'); return; }
    localStorage.setItem('imegamart_contact_info', JSON.stringify(info));
    invalidateSettingsCache();
    setSaving(false);
    toast.success('Contact details saved');
  };

  return (
    <div className="space-y-3">
      <div><label className="text-sm font-medium mb-1 block">Phone</label><input aria-label="Phone" value={info.phone} onChange={e => setInfo(p => ({ ...p, phone: e.target.value }))} className="w-full px-3 py-2 text-sm border rounded-lg" /></div>
      <div><label className="text-sm font-medium mb-1 block">Email</label><input aria-label="Email" value={info.email} onChange={e => setInfo(p => ({ ...p, email: e.target.value }))} className="w-full px-3 py-2 text-sm border rounded-lg" /></div>
      <div><label className="text-sm font-medium mb-1 block">Address</label><input aria-label="Address" value={info.address} onChange={e => setInfo(p => ({ ...p, address: e.target.value }))} className="w-full px-3 py-2 text-sm border rounded-lg" /></div>
      <div><label className="text-sm font-medium mb-1 block">WhatsApp</label><input aria-label="WhatsApp" value={info.whatsapp} onChange={e => setInfo(p => ({ ...p, whatsapp: e.target.value }))} className="w-full px-3 py-2 text-sm border rounded-lg" /></div>
      <div><label className="text-sm font-medium mb-1 block">Facebook</label><input aria-label="Facebook" value={info.facebook || ''} onChange={e => setInfo(p => ({ ...p, facebook: e.target.value }))} className="w-full px-3 py-2 text-sm border rounded-lg" /></div>
      <div><label className="text-sm font-medium mb-1 block">Instagram</label><input aria-label="Instagram" value={info.instagram || ''} onChange={e => setInfo(p => ({ ...p, instagram: e.target.value }))} className="w-full px-3 py-2 text-sm border rounded-lg" /></div>
      <p className="pt-2 text-sm text-muted-foreground">Business details — shown on the About page; leave empty to hide.</p>
      <div><label className="text-sm font-medium mb-1 block">Trade licence no.</label><input aria-label="Trade licence no." value={info.tradeLicense || ''} onChange={e => setInfo(p => ({ ...p, tradeLicense: e.target.value }))} className="w-full px-3 py-2 text-sm border rounded-lg" /></div>
      <div><label className="text-sm font-medium mb-1 block">DBID</label><input aria-label="DBID" value={info.dbid || ''} onChange={e => setInfo(p => ({ ...p, dbid: e.target.value }))} className="w-full px-3 py-2 text-sm border rounded-lg" /></div>
      <div><label className="text-sm font-medium mb-1 block">BIN</label><input aria-label="BIN" value={info.bin || ''} onChange={e => setInfo(p => ({ ...p, bin: e.target.value }))} className="w-full px-3 py-2 text-sm border rounded-lg" /></div>
      <div><label className="text-sm font-medium mb-1 block">Complaint contact (name, phone or email)</label><input aria-label="Complaint contact (name, phone or email)" value={info.complaintContact || ''} onChange={e => setInfo(p => ({ ...p, complaintContact: e.target.value }))} className="w-full px-3 py-2 text-sm border rounded-lg" /></div>
      <Button size="sm" onClick={handleSave} disabled={saving}>
        {saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
        <Save className="w-4 h-4 mr-1" /> Save
      </Button>
    </div>
  );
}

// ─── Delivery Charges Manager ───

