import { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Save, Plus, Trash2, Star, X, Loader2, GripVertical, Eye, EyeOff, LayoutGrid, ScrollText, Hash } from 'lucide-react';
import ImageUpload from '@/components/ui/image-upload';
import { getSettings, saveSetting, invalidateSettingsCache, uploadImage } from '@/services/api';
import { toast } from 'sonner';
import type { Review, HeroSlide, HeroSideBanner, PromoBanner } from '@/types';
import { defaultPromoBanners, mergePromoBanners } from '@/lib/promoBanners';
import { defaultHomeSections, type HomeSectionConfig, type SectionFilterType } from '@/lib/siteSettings';
import { useSiteSettings, persistSiteSettings } from '@/lib/siteSettings';
import { loadSettings, defaultHeroSlides, defaultTrustItems, defaultContact, defaultDelivery, defaultFlash, ICON_SUGGESTIONS, FILTER_OPTIONS } from "./shared";

export default function HeroManager() {
  const [slides, setSlides] = useState<HeroSlide[]>(defaultHeroSlides);
  const [saving, setSaving] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const queryClient = useQueryClient();

  // Detect any legacy base64 (data:) hero images that bloat settings payload.
  const base64Count = slides.filter((s) => typeof s.image === 'string' && s.image.startsWith('data:')).length;

  /** Upload all base64 hero images to file storage and persist the cleaned slides. */
  const migrateBase64 = async (input: HeroSlide[]): Promise<HeroSlide[]> => {
    const next = await Promise.all(
      input.map(async (s) => {
        if (typeof s.image !== 'string' || !s.image.startsWith('data:')) return s;
        try {
          const blob = await (await fetch(s.image)).blob();
          const file = new File([blob], `hero-${s.id}.webp`, { type: blob.type || 'image/webp' });
          const uploaded = await uploadImage(file);
          return { ...s, image: uploaded.url };
        } catch (err) {
          if (import.meta.env.DEV) console.warn('[Hero] migration failed for slide', s.id, err);
          return s;
        }
      })
    );
    const migratedCount = next.filter((s, i) => s.image !== input[i].image).length;
    if (migratedCount > 0) {
      try { await saveSetting('hero_slides', JSON.stringify(next)); } catch (e) { if (import.meta.env.DEV) console.error('[Hero] save after migration failed:', e); }
      localStorage.setItem('imegamart_hero_slides', JSON.stringify(next));
      invalidateSettingsCache();
      queryClient.invalidateQueries({ queryKey: ['heroSlides'] });
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      setSlides(next);
      toast.success(`${migratedCount}টি হিরো ছবি file storage এ migrate হয়েছে`);
    }
    return next;
  };

  const handleManualMigrate = async () => {
    setMigrating(true);
    try { await migrateBase64(slides); } finally { setMigrating(false); }
  };

  useEffect(() => {
    (async () => {
      try {
        const s = await loadSettings();
        if (s.hero_slides) {
          const parsed = typeof s.hero_slides === 'string' ? JSON.parse(s.hero_slides) : s.hero_slides;
          if (Array.isArray(parsed) && parsed.length) {
            setSlides(parsed);
            // Auto-migrate base64 → file storage in the background on first load
            const hasBase64 = parsed.some((s: HeroSlide) => typeof s.image === 'string' && s.image.startsWith('data:'));
            if (hasBase64) void migrateBase64(parsed);
          }
        }
      } catch (e) { if (import.meta.env.DEV) console.error('[Content] API save error:', e); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addSlide = () => {
    setSlides(prev => [...prev, { id: `slide-${Date.now()}`, title: '', subtitle: '', ctaText: 'Shop Now', ctaLink: '/shop', image: '', isActive: true }]);
  };

  const removeSlide = (id: string) => {
    setSlides(prev => prev.filter(s => s.id !== id));
  };

  const handleSave = async () => {
    setSaving(true);
    // Auto-migrate any legacy base64 (data:) hero images to file storage before saving.
    // This permanently removes large base64 blobs from settings, slashing payload size
    // and improving Lighthouse perf. Falls back silently to base64 if upload fails.
    let migrated = slides;
    try {
      const next = await Promise.all(
        slides.map(async (s) => {
          if (typeof s.image === 'string' && s.image.startsWith('data:')) {
            try {
              const blob = await (await fetch(s.image)).blob();
              const file = new File([blob], `hero-${s.id}.webp`, { type: blob.type || 'image/webp' });
              const uploaded = await uploadImage(file);
              return { ...s, image: uploaded.url };
            } catch (err) {
              if (import.meta.env.DEV) console.warn('[Hero] base64 migration failed, keeping inline:', err);
              return s;
            }
          }
          return s;
        })
      );
      migrated = next;
      setSlides(next);
    } catch (e) {
      if (import.meta.env.DEV) console.warn('[Hero] migration loop error:', e);
    }
    try {
      await saveSetting('hero_slides', JSON.stringify(migrated));
    } catch (e) { if (import.meta.env.DEV) console.error('[Content] API save error:', e); }
    localStorage.setItem('imegamart_hero_slides', JSON.stringify(migrated));
    invalidateSettingsCache();
    queryClient.invalidateQueries({ queryKey: ['heroSlides'] });
    queryClient.invalidateQueries({ queryKey: ['settings'] });
    setSaving(false);
    toast.success('হিরো স্লাইড সেভ হয়েছে');
  };

  const updateSlide = (i: number, field: string, value: unknown) => {
    setSlides(prev => prev.map((s, idx) => idx === i ? { ...s, [field]: value } as typeof s : s));
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">Manage hero carousel slides on the homepage.</p>
        <Button size="sm" onClick={addSlide}><Plus className="w-3.5 h-3.5 mr-1" /> Add Slide</Button>
      </div>
      {base64Count > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/10 p-3">
          <div className="flex-1 text-xs text-foreground/80">
            <strong>{base64Count}টি হিরো ছবি</strong> এখনো base64 হিসেবে database এ আছে। এগুলো file storage এ migrate করলে settings payload অনেক ছোট হবে এবং Lighthouse score বাড়বে।
          </div>
          <Button size="sm" variant="outline" onClick={handleManualMigrate} disabled={migrating}>
            {migrating ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : null}
            এখনই Migrate করুন
          </Button>
        </div>
      )}
      {slides.map((slide, i) => (
        <div key={slide.id} className="border rounded-lg p-3 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">Slide {i + 1}</p>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs">
                <input type="checkbox" checked={slide.isActive} onChange={e => updateSlide(i, 'isActive', e.target.checked)} className="rounded" />
                Active
              </label>
              <button type="button" onClick={() => removeSlide(slide.id)} aria-label="স্লাইড মুছুন" className="p-1.5 text-muted-foreground hover:text-destructive rounded">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <input aria-label="স্লাইডের শিরোনাম" value={slide.title || ''} onChange={e => updateSlide(i, 'title', e.target.value)} className="w-full px-3 py-2 text-sm border rounded-lg" placeholder="Title" />
          <input aria-label="স্লাইডের উপশিরোনাম" value={slide.subtitle || ''} onChange={e => updateSlide(i, 'subtitle', e.target.value)} className="w-full px-3 py-2 text-sm border rounded-lg" placeholder="Subtitle" />
          <div className="grid grid-cols-2 gap-2">
            <input aria-label="বাটনের লেখা" value={slide.ctaText || ''} onChange={e => updateSlide(i, 'ctaText', e.target.value)} className="w-full px-3 py-2 text-sm border rounded-lg" placeholder="CTA Text" />
            <input aria-label="বাটনের লিংক" value={slide.ctaLink || ''} onChange={e => updateSlide(i, 'ctaLink', e.target.value)} className="w-full px-3 py-2 text-sm border rounded-lg" placeholder="CTA Link" />
          </div>
          <ImageUpload
            compact
            value={slide.image}
            onUpload={async ({ url, blob, fileName }) => {
              // Try server upload first (returns a real file URL — much smaller payload).
              // If it fails (server down, permission issues), fall back to the optimized
              // base64 data URL so the existing behavior is preserved.
              try {
                const uploaded = await uploadImage(
                  new File([blob], fileName, { type: blob.type || 'image/webp' })
                );
                updateSlide(i, 'image', uploaded.url);
              } catch (err) {
                if (import.meta.env.DEV) console.warn('[Hero] server upload failed, using base64 fallback:', err);
                updateSlide(i, 'image', url);
              }
            }}
            optimizeOptions={{ maxWidth: 1920, maxSizeMB: 2, quality: 0.95 }}
            label="হিরো ছবি আপলোড"
          />
        </div>
      ))}
      <Button size="sm" onClick={handleSave} disabled={saving}>
        {saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
        <Save className="w-4 h-4 mr-1" /> Save Changes
      </Button>
      <SideBannerManager />
    </div>
  );
}

/** The square (1:1) promo box shown beside the hero slider. */
function SideBannerManager() {
  const [banner, setBanner] = useState<HeroSideBanner>({ image: '', link: '/shop', alt: '', isActive: true });
  const [saving, setSaving] = useState(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    void loadSettings().then((s) => {
      const raw = (s as Record<string, unknown>).hero_side_banner;
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (parsed && typeof parsed === 'object') setBanner((b) => ({ ...b, ...(parsed as HeroSideBanner) }));
    }).catch(() => {});
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      await saveSetting('hero_side_banner', JSON.stringify(banner));
      invalidateSettingsCache();
      queryClient.invalidateQueries({ queryKey: ['heroSideBanner'] });
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      toast.success('Side banner saved');
    } catch {
      toast.error('Side banner could not be saved');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-6 space-y-2 rounded-lg border p-3">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium">Side box banner (1:1)</p>
          <p className="text-xs text-muted-foreground">Square image shown beside the hero slider. Upload a 1:1 image, e.g. 800 × 800.</p>
        </div>
        <label className="inline-flex items-center gap-1.5 text-xs">
          <input type="checkbox" checked={banner.isActive} onChange={(e) => setBanner({ ...banner, isActive: e.target.checked })} className="rounded" />
          Active
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <input aria-label="Side banner link" value={banner.link || ''} onChange={(e) => setBanner({ ...banner, link: e.target.value })} className="w-full px-3 py-2 text-sm border rounded-lg" placeholder="Link, e.g. /shop or /product/..." />
        <input aria-label="Side banner alt text" value={banner.alt || ''} onChange={(e) => setBanner({ ...banner, alt: e.target.value })} className="w-full px-3 py-2 text-sm border rounded-lg" placeholder="Image description" />
      </div>
      <ImageUpload
        compact
        value={banner.image}
        onUpload={async ({ blob, fileName }) => {
          try {
            const uploaded = await uploadImage(new File([blob], fileName, { type: blob.type || 'image/webp' }));
            setBanner((b) => ({ ...b, image: uploaded.url }));
          } catch {
            toast.error('Image upload failed');
          }
        }}
        optimizeOptions={{ maxWidth: 1000, maxSizeMB: 1, quality: 0.92 }}
        label="Upload side banner"
      />
      <Button size="sm" onClick={save} disabled={saving || !banner.image}>
        {saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
        <Save className="w-4 h-4 mr-1" /> Save side banner
      </Button>
    </div>
  );
}

// ─── Trust Bar Manager (Full CRUD) ───

