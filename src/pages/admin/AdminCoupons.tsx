import { useState, useEffect, useCallback } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { Plus, Edit2, Trash2, X, Copy, Check, Save, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getCoupons, createCoupon, updateCoupon, deleteCoupon as deleteCouponApi } from '@/services/api';
import { toast } from 'sonner';
import type { Coupon } from '@/types';

const emptyCoupon = (): Omit<Coupon, 'id'> => ({
  code: '', type: 'percentage', value: 10, minOrderAmount: 0, maxDiscount: undefined,
  usageLimit: undefined, usedCount: 0, validFrom: new Date().toISOString().slice(0, 10),
  validTo: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10), isActive: true,
});

export default function AdminCoupons() {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editCoupon, setEditCoupon] = useState<Coupon | null>(null);
  const [form, setForm] = useState<Omit<Coupon, 'id'>>(emptyCoupon());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');

  const sortedCoupons = [...coupons].sort((a, b) => {
    const da = new Date(a.validTo).getTime();
    const db = new Date(b.validTo).getTime();
    return sortOrder === 'newest' ? db - da : da - db;
  });

  const loadCoupons = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getCoupons();
      setCoupons(data);
    } catch {
      setCoupons([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { loadCoupons(); }, [loadCoupons]);

  // No longer needed — using individual CRUD endpoints

  const openAdd = () => {
    setEditCoupon(null);
    setForm(emptyCoupon());
    setShowForm(true);
  };

  const openEdit = (c: Coupon) => {
    setEditCoupon(c);
    setForm({ code: c.code, type: c.type, value: c.value, minOrderAmount: c.minOrderAmount, maxDiscount: c.maxDiscount, usageLimit: c.usageLimit, usedCount: c.usedCount, validFrom: c.validFrom, validTo: c.validTo, isActive: c.isActive });
    setShowForm(true);
  };

  const handleSave = async () => {
    if (!form.code.trim()) { toast.error('কুপন কোড আবশ্যক'); return; }
    setSaving(true);
    try {
      if (editCoupon) {
        await updateCoupon(editCoupon.id, { ...form, code: form.code.toUpperCase().trim() });
        toast.success('কুপন আপডেট হয়েছে');
      } else {
        await createCoupon({ ...form, code: form.code.toUpperCase().trim() });
        toast.success('কুপন যোগ হয়েছে');
      }
      setShowForm(false);
      loadCoupons();
    } catch (err) {
      toast.error(getErrorMessage(err) || 'সেভ করতে সমস্যা হয়েছে');
    }
    setSaving(false);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('এই কুপন মুছে ফেলতে চান?')) return;
    try {
      await deleteCouponApi(id);
      toast.success('কুপন মুছে ফেলা হয়েছে');
      loadCoupons();
    } catch (err) {
      toast.error(getErrorMessage(err) || 'মুছতে সমস্যা হয়েছে');
    }
  };

  const toggleActive = async (id: string) => {
    const coupon = coupons.find(c => c.id === id);
    if (!coupon) return;
    try {
      await updateCoupon(id, { isActive: coupon.isActive ? 0 : 1 });
      loadCoupons();
    } catch (e) { if (import.meta.env.DEV) console.error('[Coupons] Toggle failed:', e); toast.error('কুপন আপডেট ব্যর্থ'); }
  };

  const copyCode = (code: string, id: string) => {
    navigator.clipboard.writeText(code);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  if (loading) {
    return <div className="text-center py-12"><Loader2 className="w-6 h-6 animate-spin mx-auto text-muted-foreground" /></div>;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-heading font-bold">Coupons ({coupons.length})</h2>
        <div className="flex items-center gap-2">
          <select value={sortOrder} onChange={e => setSortOrder(e.target.value as 'newest' | 'oldest')}
            aria-label="Sort coupons"
            className="px-3 py-2 text-sm border rounded-lg bg-background">
            <option value="newest">মেয়াদ: নতুন আগে</option>
            <option value="oldest">মেয়াদ: পুরাতন আগে</option>
          </select>
          <Button size="sm" onClick={openAdd}><Plus className="w-4 h-4 mr-1" /> Add Coupon</Button>
        </div>
      </div>

      <div className="bg-background border rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-secondary/30">
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Code</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Type</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Value</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Usage</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Valid Until</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Status</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Actions</th>
            </tr>
          </thead>
          <tbody>
            {sortedCoupons.map(c => (
              <tr key={c.id} className="border-b last:border-0 hover:bg-secondary/20">
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold">{c.code}</span>
                    <button type="button" onClick={() => copyCode(c.code, c.id)} aria-label={`কুপন ${c.code} কপি করুন`} className="p-1.5 rounded hover:bg-secondary">
                      {copiedId === c.id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3 text-muted-foreground" />}
                    </button>
                  </div>
                </td>
                <td className="px-4 py-2.5 capitalize">{c.type}</td>
                <td className="px-4 py-2.5 font-medium">{c.type === 'percentage' ? `${c.value}%` : `৳${c.value}`}</td>
                <td className="px-4 py-2.5">{c.usedCount}/{c.usageLimit || '∞'}</td>
                <td className="px-4 py-2.5 text-muted-foreground">{c.validTo}</td>
                <td className="px-4 py-2.5">
                  <button onClick={() => toggleActive(c.id)}
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${c.isActive ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                    {c.isActive ? 'Active' : 'Inactive'}
                  </button>
                </td>
                <td className="px-4 py-2.5">
                  <div className="flex gap-1">
                    <button type="button" onClick={() => openEdit(c)} aria-label={`কুপন ${c.code} সম্পাদনা`} className="p-1.5 rounded hover:bg-secondary"><Edit2 className="w-3.5 h-3.5" aria-hidden="true" /></button>
                    <button type="button" onClick={() => handleDelete(c.id)} aria-label={`কুপন ${c.code} মুছুন`} className="p-1.5 rounded hover:bg-destructive/10 text-destructive"><Trash2 className="w-3.5 h-3.5" aria-hidden="true" /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {coupons.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">কোনো কুপন নেই</p>}
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-foreground/50 backdrop-blur-sm" onClick={() => setShowForm(false)} />
          <div className="relative bg-card rounded-2xl w-full max-w-md m-4 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-heading font-bold">{editCoupon ? 'Edit Coupon' : 'Add Coupon'}</h3>
              <button onClick={() => setShowForm(false)}><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label htmlFor="coupon-code" className="text-sm font-medium mb-1 block">Code</label>
                <input id="coupon-code" value={form.code} onChange={e => setForm(f => ({ ...f, code: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border rounded-lg font-mono uppercase" placeholder="SAVE20" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="coupon-type" className="text-sm font-medium mb-1 block">Type</label>
                  <select id="coupon-type" value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value as 'percentage' | 'fixed' }))}
                    className="w-full px-3 py-2 text-sm border rounded-lg bg-background">
                    <option value="percentage">Percentage</option>
                    <option value="fixed">Fixed Amount</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="coupon-value" className="text-sm font-medium mb-1 block">Value</label>
                  <input id="coupon-value" type="number" value={form.value} onChange={e => setForm(f => ({ ...f, value: parseFloat(e.target.value) || 0 }))}
                    className="w-full px-3 py-2 text-sm border rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="coupon-min" className="text-sm font-medium mb-1 block">Min Order (৳)</label>
                  <input id="coupon-min" type="number" value={form.minOrderAmount || ''} onChange={e => setForm(f => ({ ...f, minOrderAmount: parseFloat(e.target.value) || 0 }))}
                    className="w-full px-3 py-2 text-sm border rounded-lg" />
                </div>
                <div>
                  <label htmlFor="coupon-limit" className="text-sm font-medium mb-1 block">Usage Limit</label>
                  <input id="coupon-limit" type="number" value={form.usageLimit || ''} onChange={e => setForm(f => ({ ...f, usageLimit: parseInt(e.target.value) || undefined }))}
                    className="w-full px-3 py-2 text-sm border rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="coupon-from" className="text-sm font-medium mb-1 block">Valid From</label>
                  <input id="coupon-from" type="date" value={form.validFrom} onChange={e => setForm(f => ({ ...f, validFrom: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border rounded-lg" />
                </div>
                <div>
                  <label htmlFor="coupon-to" className="text-sm font-medium mb-1 block">Valid To</label>
                  <input id="coupon-to" type="date" value={form.validTo} onChange={e => setForm(f => ({ ...f, validTo: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border rounded-lg" />
                </div>
              </div>
              {form.type === 'percentage' && (
                <div>
                  <label htmlFor="coupon-max-disc" className="text-sm font-medium mb-1 block">Max Discount (৳)</label>
                  <input id="coupon-max-disc" type="number" value={form.maxDiscount || ''} onChange={e => setForm(f => ({ ...f, maxDiscount: parseFloat(e.target.value) || undefined }))}
                    className="w-full px-3 py-2 text-sm border rounded-lg" placeholder="Optional" />
                </div>
              )}
              <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
                <input type="checkbox" checked={form.isActive} onChange={e => setForm(f => ({ ...f, isActive: e.target.checked }))} className="rounded accent-primary w-4 h-4" />
                Active
              </label>
              <div className="flex gap-2 pt-2">
                <Button className="flex-1" onClick={handleSave} disabled={saving}>
                  {saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
                  <Save className="w-4 h-4 mr-1" /> {editCoupon ? 'Update' : 'Add'}
                </Button>
                <Button variant="outline" onClick={() => setShowForm(false)}>Cancel</Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
