import { useState, useEffect, useCallback } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { Plus, Edit2, Trash2, X, Copy, Check, Save, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getCoupons, createCoupon, updateCoupon, deleteCoupon as deleteCouponApi, getProducts } from '@/services/api';
import { toast } from 'sonner';
import type { Coupon } from '@/types';

const emptyCoupon = (): Omit<Coupon, 'id'> => ({
  code: '', type: 'percentage', value: 10, minOrderAmount: 0, maxDiscount: undefined,
  usageLimit: undefined, usedCount: 0, validFrom: new Date().toISOString().slice(0, 10),
  validTo: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10), isActive: true,
  productIds: [],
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
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const [productSearch, setProductSearch] = useState('');

  useEffect(() => {
    getProducts({ fresh: true }).then((list) => setProducts(list.map((p) => ({ id: String(p.id), name: p.name })))).catch(() => setProducts([]));
  }, []);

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
    setForm({ code: c.code, type: c.type, value: c.value, minOrderAmount: c.minOrderAmount, maxDiscount: c.maxDiscount, usageLimit: c.usageLimit, usedCount: c.usedCount, validFrom: c.validFrom.slice(0, 10), validTo: c.validTo.slice(0, 10), isActive: c.isActive, productIds: c.productIds ?? [] });
    setProductSearch('');
    setShowForm(true);
  };

  const handleSave = async () => {
    if (!form.code.trim()) { toast.error('Coupon code is required'); return; }
    if (!(form.value > 0)) { toast.error('Value must be more than 0'); return; }
    if (form.type === 'percentage' && form.value > 100) { toast.error('A percentage cannot be more than 100'); return; }
    if (form.validTo < form.validFrom) { toast.error('"Valid To" is before "Valid From"'); return; }
    setSaving(true);
    try {
      if (editCoupon) {
        await updateCoupon(editCoupon.id, { ...form, code: form.code.toUpperCase().trim() });
        toast.success('Coupon updated');
      } else {
        await createCoupon({ ...form, code: form.code.toUpperCase().trim() });
        toast.success('Coupon added');
      }
      setShowForm(false);
      loadCoupons();
    } catch (err) {
      toast.error(getErrorMessage(err) || 'Could not save');
    }
    setSaving(false);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this coupon?')) return;
    try {
      await deleteCouponApi(id);
      toast.success('Coupon deleted');
      loadCoupons();
    } catch (err) {
      toast.error(getErrorMessage(err) || 'Could not delete');
    }
  };

  const toggleActive = async (id: string) => {
    const coupon = coupons.find(c => c.id === id);
    if (!coupon) return;
    try {
      await updateCoupon(id, { isActive: coupon.isActive ? 0 : 1 });
      loadCoupons();
    } catch (e) { if (import.meta.env.DEV) console.error('[Coupons] Toggle failed:', e); toast.error('Coupon update failed'); }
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
            <option value="newest">Expiry: newest first</option>
            <option value="oldest">Expiry: oldest first</option>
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
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Products</th>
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
                    <button type="button" onClick={() => copyCode(c.code, c.id)} aria-label={`Coupon ${c.code} Copy`} className="p-1.5 rounded hover:bg-secondary">
                      {copiedId === c.id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3 text-muted-foreground" />}
                    </button>
                  </div>
                </td>
                <td className="px-4 py-2.5 capitalize">{c.type}</td>
                <td className="px-4 py-2.5 font-medium">{c.type === 'percentage' ? `${c.value}%` : `৳${c.value}`}</td>
                <td className="px-4 py-2.5 text-muted-foreground">{c.productIds?.length ? `${c.productIds.length} selected` : 'All'}</td>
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
                    <button type="button" onClick={() => openEdit(c)} aria-label={`Coupon ${c.code} Edit`} className="p-1.5 rounded hover:bg-secondary"><Edit2 className="w-3.5 h-3.5" aria-hidden="true" /></button>
                    <button type="button" onClick={() => handleDelete(c.id)} aria-label={`Coupon ${c.code} Delete`} className="p-1.5 rounded hover:bg-destructive/10 text-destructive"><Trash2 className="w-3.5 h-3.5" aria-hidden="true" /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {coupons.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">No coupons</p>}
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
              <fieldset className="rounded-lg border p-3">
                <legend className="px-1 text-sm font-medium">Applies to</legend>
                <div className="flex flex-wrap gap-4 text-sm">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="radio" name="coupon-scope" checked={(form.productIds ?? []).length === 0} onChange={() => setForm(f => ({ ...f, productIds: [] }))} className="accent-primary" /> All products
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="radio" name="coupon-scope" checked={(form.productIds ?? []).length > 0} onChange={() => setForm(f => ({ ...f, productIds: f.productIds?.length ? f.productIds : [products[0]?.id].filter(Boolean) }))} className="accent-primary" /> Only selected products
                  </label>
                </div>
                {(form.productIds ?? []).length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    <input value={productSearch} onChange={e => setProductSearch(e.target.value)} placeholder="Search products…" aria-label="Search products" className="w-full px-3 py-1.5 text-sm border rounded-lg" />
                    <div className="max-h-40 overflow-y-auto rounded-lg border divide-y">
                      {products.filter(p => p.name.toLowerCase().includes(productSearch.toLowerCase())).map(p => {
                        const on = (form.productIds ?? []).includes(p.id);
                        return (
                          <label key={p.id} className="flex items-center gap-2 px-2.5 py-1.5 text-sm cursor-pointer hover:bg-secondary/40">
                            <input type="checkbox" checked={on} onChange={() => setForm(f => ({ ...f, productIds: on ? (f.productIds ?? []).filter(id => id !== p.id) : [...(f.productIds ?? []), p.id] }))} className="rounded accent-primary w-4 h-4" />
                            <span className="truncate">{p.name}</span>
                          </label>
                        );
                      })}
                      {products.length === 0 && <p className="px-2.5 py-2 text-xs text-muted-foreground">No products yet</p>}
                    </div>
                    <p className="text-[11px] text-muted-foreground">{(form.productIds ?? []).length} selected — the discount and the minimum apply to these items only.</p>
                  </div>
                )}
              </fieldset>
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
