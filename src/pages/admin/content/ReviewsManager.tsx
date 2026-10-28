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

export default function ReviewsManager() {
  const [reviewsList, setReviewsList] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editIdx, setEditIdx] = useState<number | null>(null);
  const [form, setForm] = useState({ customerName: '', rating: 5, comment: '', isVerified: true });

  useEffect(() => { loadReviews(); }, []);

  const loadReviews = async () => {
    setLoading(true);
    try {
      const settings = await loadSettings();
      if (settings.customer_reviews) {
        const parsed = typeof settings.customer_reviews === 'string'
          ? JSON.parse(settings.customer_reviews) : settings.customer_reviews;
        if (Array.isArray(parsed) && parsed.length > 0) { setReviewsList(parsed); setLoading(false); return; }
      }
    } catch (e) { if (import.meta.env.DEV) console.error('[Content] API save error:', e); }
    try {
      const local = JSON.parse(localStorage.getItem('imegamart_reviews') || 'null');
      if (Array.isArray(local) && local.length > 0) { setReviewsList(local); setLoading(false); return; }
    } catch (e) { if (import.meta.env.DEV) console.error('[Content] API save error:', e); }
    setReviewsList([]);
    setLoading(false);
  };

  const saveReviews = async (updated: Review[]) => {
    setSaving(true);
    try { await saveSetting('customer_reviews', JSON.stringify(updated)); } catch (e) { if (import.meta.env.DEV) console.error('[Content] API save error:', e); setSaving(false); toast.error('Could not save. Check your connection or sign in again.'); return; }
    localStorage.setItem('imegamart_reviews', JSON.stringify(updated));
    invalidateSettingsCache();
    setReviewsList(updated);
    setSaving(false);
    toast.success('Reviews saved');
  };

  const openAdd = () => { setEditIdx(null); setForm({ customerName: '', rating: 5, comment: '', isVerified: true }); setShowForm(true); };
  const openEdit = (idx: number) => {
    const r = reviewsList[idx];
    setEditIdx(idx);
    setForm({ customerName: r.customerName, rating: r.rating, comment: r.comment, isVerified: r.isVerified });
    setShowForm(true);
  };

  const handleSave = () => {
    if (!form.customerName.trim() || !form.comment.trim()) { toast.error('Name and comment are required'); return; }
    const review: Review = {
      id: editIdx !== null ? reviewsList[editIdx].id : `rev_${Date.now()}`,
      productId: editIdx !== null ? reviewsList[editIdx].productId : '',
      customerName: form.customerName.trim(), rating: form.rating,
      comment: form.comment.trim(), isVerified: form.isVerified,
      createdAt: editIdx !== null ? reviewsList[editIdx].createdAt : new Date().toISOString().slice(0, 10),
    };
    const updated = editIdx !== null
      ? reviewsList.map((r, i) => i === editIdx ? review : r)
      : [...reviewsList, review];
    saveReviews(updated);
    setShowForm(false);
  };

  const handleDelete = (idx: number) => {
    if (!confirm('Delete this review?')) return;
    saveReviews(reviewsList.filter((_, i) => i !== idx));
  };

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-primary" /></div>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium">Manage customer reviews</p>
          <p className="text-xs text-muted-foreground mt-0.5">Edit the reviews shown on the homepage</p>
        </div>
        <Button size="sm" onClick={openAdd}><Plus className="w-3.5 h-3.5 mr-1" /> New review</Button>
      </div>

      <div className="space-y-2">
        {reviewsList.map((r, i) => (
          <div key={r.id} className="flex items-start gap-3 border rounded-lg p-3 hover:bg-secondary/20 transition-colors">
            <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
              <span className="text-xs font-bold text-primary">{r.customerName.charAt(0)}</span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">{r.customerName}</span>
                <div className="flex gap-0.5">
                  {[1, 2, 3, 4, 5].map(s => (
                    <Star key={s} className={`w-3 h-3 ${s <= r.rating ? 'fill-accent text-accent' : 'text-border'}`} />
                  ))}
                </div>
                {r.isVerified && <span className="text-[10px] text-success font-medium">✓ Verified</span>}
              </div>
              <p className="text-xs text-muted-foreground mt-1 line-clamp-2">"{r.comment}"</p>
            </div>
            <div className="flex gap-1 shrink-0">
              <button type="button" onClick={() => openEdit(i)} aria-label="Edit review" className="p-1.5 rounded hover:bg-secondary"><Save className="w-3.5 h-3.5" aria-hidden="true" /></button>
              <button type="button" onClick={() => handleDelete(i)} aria-label="Delete review" className="p-1.5 rounded hover:bg-destructive/10 text-destructive"><Trash2 className="w-3.5 h-3.5" aria-hidden="true" /></button>
            </div>
          </div>
        ))}
        {reviewsList.length === 0 && <p className="text-sm text-muted-foreground text-center py-6">No reviews. Add one.</p>}
      </div>

      {showForm && (
        <div className="border rounded-lg p-4 space-y-3 bg-secondary/30">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">{editIdx !== null ? 'Edit review' : 'New review'}</p>
            <button onClick={() => setShowForm(false)}><X className="w-4 h-4" /></button>
          </div>
          <input value={form.customerName} onChange={e => setForm(p => ({ ...p, customerName: e.target.value }))} className="w-full px-3 py-2 text-sm border rounded-lg" placeholder="Customer Name" />
          <div className="flex items-center gap-2">
            <span className="text-sm">Rating:</span>
            {[1, 2, 3, 4, 5].map(s => (
              <button key={s} onClick={() => setForm(p => ({ ...p, rating: s }))}>
                <Star className={`w-5 h-5 ${s <= form.rating ? 'fill-accent text-accent' : 'text-border'}`} />
              </button>
            ))}
          </div>
          <textarea value={form.comment} onChange={e => setForm(p => ({ ...p, comment: e.target.value }))} rows={3} className="w-full px-3 py-2 text-sm border rounded-lg resize-none" placeholder="Review comment" />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.isVerified} onChange={e => setForm(p => ({ ...p, isVerified: e.target.checked }))} className="rounded" /> Verified Purchase
          </label>
          <Button size="sm" onClick={handleSave} disabled={saving}>
            {saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
            <Save className="w-4 h-4 mr-1" /> {editIdx !== null ? 'Update' : 'Add'} Review
          </Button>
        </div>
      )}
    </div>
  );
}
