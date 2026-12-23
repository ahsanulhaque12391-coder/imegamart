import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Save, Loader2, Flame, LayoutPanelTop } from 'lucide-react';
import { toast } from 'sonner';
import BannerSizeGuide from './BannerSizeGuide';
import ImageUpload from '@/components/ui/image-upload';
import { uploadImage } from '@/services/api';
import { useSiteSettings, persistSiteSettings, type HeroTileSettings } from '@/lib/siteSettings';
import { OFFERS_PATH } from '@/lib/storeLinks';

const inputClass = 'w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15';
const labelClass = 'mb-1 block text-[13px] font-semibold text-gray-700';

const TONE_PREVIEW: Record<HeroTileSettings['tone'], string> = {
  red: 'bg-gradient-to-br from-primary to-[#ff5a66] text-white',
  navy: 'bg-foreground text-white',
  pink: 'bg-[#fdeef0] text-foreground',
};

/** The two stacked tiles beside the hero banner (desktop) — Admin → Content → Hero Tiles. */
export function HeroTilesManager() {
  const settings = useSiteSettings();
  const [tiles, setTiles] = useState<[HeroTileSettings, HeroTileSettings]>(settings.heroTiles);
  const [saving, setSaving] = useState(false);

  const update = (i: number, patch: Partial<HeroTileSettings>) =>
    setTiles((prev) => prev.map((t, j) => (j === i ? { ...t, ...patch } : t)) as [HeroTileSettings, HeroTileSettings]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await persistSiteSettings({ ...settings, heroTiles: tiles });
      toast.success('Hero tiles saved');
    } catch {
      toast.error('Could not save. Check your connection or sign in again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <BannerSizeGuide />
      <p className="flex items-start gap-2 rounded-2xl bg-[#fdeef0] px-4 py-3 text-[13px] text-gray-700">
        <LayoutPanelTop className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        These two tiles sit beside the main hero banner on desktop. On phones only the main banner shows, so tiles are desktop-only. Turn both off and the banner goes full width.
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        {tiles.map((tile, i) => (
          <div key={i} className="space-y-3 rounded-3xl border border-gray-100 bg-[#f8f9fa] p-4">
            <div className={`relative flex aspect-[394/208] w-full flex-col items-center justify-center overflow-hidden rounded-xl p-4 text-center ${TONE_PREVIEW[tile.tone]}`}>
              {tile.image && <img src={tile.image} alt="" className="absolute inset-0 h-full w-full object-cover" />}
              {(tile.title.trim() || tile.subtitle.trim()) && (
                <span className={`relative flex flex-col items-center ${tile.image ? 'text-white [text-shadow:0_1px_8px_rgba(0,0,0,0.55)]' : ''}`}>
                  <span className="line-clamp-2 text-base font-bold">{tile.title || 'Tile title'}</span>
                  {tile.subtitle && <span className="line-clamp-2 text-xs font-medium opacity-85">{tile.subtitle}</span>}
                </span>
              )}
            </div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={tile.enabled} onChange={(e) => update(i, { enabled: e.target.checked })} className="h-4 w-4 rounded accent-[#d71a28]" />
              Show tile {i + 1}
            </label>
            <div>
              <label className={labelClass} htmlFor={`tile-title-${i}`}>Title</label>
              <input id={`tile-title-${i}`} value={tile.title} maxLength={60} onChange={(e) => update(i, { title: e.target.value })} className={inputClass} />
            </div>
            <div>
              <label className={labelClass} htmlFor={`tile-sub-${i}`}>Subtitle</label>
              <input id={`tile-sub-${i}`} value={tile.subtitle} maxLength={80} onChange={(e) => update(i, { subtitle: e.target.value })} className={inputClass} />
            </div>
            <div>
              <span className={labelClass}>Tile image (optional) — 1200 × 635 px</span>
              <ImageUpload
                compact
                value={tile.image}
                onClear={() => update(i, { image: '' })}
                onUpload={async ({ blob, fileName }) => {
                  // Server file only: a base64 tile inside site_branding would
                  // bloat every page's settings payload (same rule as banners).
                  try {
                    const uploaded = await uploadImage(new File([blob], fileName, { type: blob.type || 'image/webp' }));
                    update(i, { image: uploaded.url });
                  } catch {
                    toast.error('Tile image upload failed. Check your connection or sign in again.');
                  }
                }}
                optimizeOptions={{ maxWidth: 1200, maxHeight: 635, maxSizeMB: 0.3, quality: 0.88 }}
                label="Upload tile image — 1200 × 635 px (1.89:1)"
              />
              <p className="mt-1 text-xs text-muted-foreground">1200 × 635 px (1.89:1), WebP/JPG, ≤300 KB। Image দিলে tile জুড়ে ছবি বসবে, title/subtitle ছবির উপর দেখাবে; text ছবির ভিতরে থাকলে title/subtitle খালি রাখুন।</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass} htmlFor={`tile-link-${i}`}>Link</label>
                <input id={`tile-link-${i}`} value={tile.link} placeholder="/shop" onChange={(e) => update(i, { link: e.target.value })} className={inputClass} />
              </div>
              <div>
                <label className={labelClass} htmlFor={`tile-tone-${i}`}>Colour</label>
                <select id={`tile-tone-${i}`} value={tile.tone} onChange={(e) => update(i, { tone: e.target.value as HeroTileSettings['tone'] })} className={inputClass}>
                  <option value="red">Red gradient</option>
                  <option value="navy">Navy</option>
                  <option value="pink">Pale pink</option>
                </select>
              </div>
            </div>
          </div>
        ))}
      </div>
      <Button onClick={handleSave} disabled={saving} className="rounded-xl">
        {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />} Save hero tiles
      </Button>
    </div>
  );
}

/** Header Hot Offer button + phone Offers tab + drawer row — Admin → Content → Hot Offer. */
export function HotOfferManager() {
  const settings = useSiteSettings();
  const [hot, setHot] = useState(settings.hotOffer);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await persistSiteSettings({ ...settings, hotOffer: { ...hot, link: hot.link.trim() || OFFERS_PATH } });
      toast.success('Hot Offer saved');
    } catch {
      toast.error('Could not save. Check your connection or sign in again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-xl space-y-4">
      <p className="flex items-start gap-2 rounded-2xl bg-[#fdeef0] px-4 py-3 text-[13px] text-gray-700">
        <Flame className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        One switch controls the red Hot Offer button in the header, the Offers tab in the phone bottom bar and the Hot Offer row in the phone menu. The default link opens the offer page: flash-sale products while the sale runs, otherwise every discounted product — it never opens an empty page.
      </p>
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={hot.enabled} onChange={(e) => setHot((p) => ({ ...p, enabled: e.target.checked }))} className="h-4 w-4 rounded accent-[#d71a28]" />
        Show Hot Offer everywhere
      </label>
      <div>
        <label className={labelClass} htmlFor="hot-label">Button label (blank = “Hot Offer” / “অফার”)</label>
        <input id="hot-label" value={hot.label} maxLength={24} placeholder="Hot Offer" onChange={(e) => setHot((p) => ({ ...p, label: e.target.value }))} className={inputClass} />
      </div>
      <div>
        <label className={labelClass} htmlFor="hot-link">Link</label>
        <input id="hot-link" value={hot.link} placeholder={OFFERS_PATH} onChange={(e) => setHot((p) => ({ ...p, link: e.target.value }))} className={inputClass} />
      </div>
      <Button onClick={handleSave} disabled={saving} className="rounded-xl">
        {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />} Save Hot Offer
      </Button>
    </div>
  );
}
