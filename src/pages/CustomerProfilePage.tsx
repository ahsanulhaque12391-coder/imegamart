import { useState, useEffect } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { useNavigate, Link } from 'react-router-dom';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import { toast } from 'sonner';
import { Loader2, User, Save, LogOut, Package, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getOrders, type ApiOrder } from '@/services/api';

export default function CustomerProfilePage() {
  const { customer, loading: authLoading, updateProfile, logout } = useCustomerAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [saving, setSaving] = useState(false);
  const [orders, setOrders] = useState<ApiOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);

  useEffect(() => {
    if (!authLoading && !customer) navigate('/login');
  }, [authLoading, customer, navigate]);

  useEffect(() => {
    if (customer) {
      setName(customer.name || '');
      setPhone(customer.phone || '');
      setAddress(customer.address || '');
      if (customer.phone) {
        setOrdersLoading(true);
        getOrders().then(all => {
          const mine = all.filter(o => o.customer_phone === customer.phone || o.customer_email === customer.email);
          setOrders(mine);
        }).catch(() => {}).finally(() => setOrdersLoading(false));
      }
    }
  }, [customer]);

  if (authLoading || !customer) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateProfile({ name, phone, address });
      toast.success('প্রোফাইল আপডেট হয়েছে');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
    setSaving(false);
  };

  const handleLogout = () => {
    logout();
    navigate('/');
    toast.success('লগআউট সফল');
  };

  const statusLabels: Record<string, string> = {
    pending: 'পেন্ডিং', confirmed: 'কনফার্মড', processing: 'প্রসেসিং',
    shipped: 'শিপড', delivered: 'ডেলিভারড', cancelled: 'বাতিল',
  };

  const statusColors: Record<string, string> = {
    pending: 'bg-amber-500/10 text-amber-700', confirmed: 'bg-blue-500/10 text-blue-700',
    processing: 'bg-purple-500/10 text-purple-700', shipped: 'bg-indigo-500/10 text-indigo-700',
    delivered: 'bg-emerald-500/10 text-emerald-700', cancelled: 'bg-red-500/10 text-red-700',
  };

  const inputClass = "w-full px-5 py-3.5 text-sm border border-border/20 rounded-full bg-secondary/20 focus:bg-background focus:outline-none focus:ring-2 focus:ring-primary/10 transition-all duration-500";

  return (
    <div className="container max-w-2xl py-8 md:py-12 space-y-8">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-full bg-primary/6 flex items-center justify-center">
            <User className="w-6 h-6 text-primary" />
          </div>
          <div>
            <h1 className="text-xl font-heading font-bold tracking-tight">আমার প্রোফাইল</h1>
            <p className="text-xs text-muted-foreground/50">{customer.email}</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={handleLogout} className="gap-1.5">
          <LogOut className="w-3.5 h-3.5" /> লগআউট
        </Button>
      </div>

      {/* Profile Form */}
      <div className="bg-card rounded-3xl p-6 md:p-8 shadow-[0_2px_12px_-4px_hsl(0_0%_0%/0.04)]">
        <h2 className="text-sm font-heading font-semibold mb-6 text-muted-foreground/60 uppercase tracking-[0.15em]">ব্যক্তিগত তথ্য</h2>
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="text-[11px] font-medium text-muted-foreground/50 mb-1.5 block uppercase tracking-wider">নাম</label>
            <input type="text" value={name} onChange={e => setName(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className="text-[11px] font-medium text-muted-foreground/50 mb-1.5 block uppercase tracking-wider">ইমেইল</label>
            <input type="email" value={customer.email} disabled className={`${inputClass} opacity-50`} />
          </div>
          <div>
            <label className="text-[11px] font-medium text-muted-foreground/50 mb-1.5 block uppercase tracking-wider">ফোন</label>
            <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} className={inputClass} placeholder="01XXXXXXXXX" />
          </div>
          <div>
            <label className="text-[11px] font-medium text-muted-foreground/50 mb-1.5 block uppercase tracking-wider">ঠিকানা</label>
            <textarea value={address} onChange={e => setAddress(e.target.value)} rows={3}
              className="w-full px-5 py-3.5 text-sm border border-border/20 rounded-2xl bg-secondary/20 focus:bg-background focus:outline-none focus:ring-2 focus:ring-primary/10 transition-all duration-500 resize-none"
              placeholder="আপনার ডেলিভারি ঠিকানা" />
          </div>
          <Button type="submit" disabled={saving} className="gap-1.5">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            সেভ করুন
          </Button>
        </form>
      </div>

      {/* Orders */}
      <div className="bg-card rounded-3xl p-6 md:p-8 shadow-[0_2px_12px_-4px_hsl(0_0%_0%/0.04)]">
        <h2 className="text-sm font-heading font-semibold mb-6 flex items-center gap-2 text-muted-foreground/60 uppercase tracking-[0.15em]">
          <Package className="w-4 h-4" /> আমার অর্ডার
        </h2>
        {ordersLoading ? (
          <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground/30" /></div>
        ) : orders.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-sm text-muted-foreground/40">কোনো অর্ডার পাওয়া যায়নি</p>
          </div>
        ) : (
          <div className="space-y-3">
            {orders.map(o => (
              <div key={o.order_id} className="rounded-2xl bg-secondary/15 p-4 md:p-5 flex items-center justify-between transition-all duration-500 hover:bg-secondary/25">
                <div>
                  <p className="text-sm font-mono font-semibold">{o.order_id}</p>
                  <p className="text-[11px] text-muted-foreground/50 mt-1">
                    {new Date(o.created_at).toLocaleDateString('bn-BD')} — ৳{Number(o.total).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className={`px-3 py-1 rounded-full text-[10px] font-medium ${statusColors[o.status] || 'bg-secondary'}`}>
                    {statusLabels[o.status] || o.status}
                  </span>
                  <Link to={`/track-order?oid=${o.order_id}`} className="p-2 rounded-full hover:bg-secondary/50 transition-all duration-500" title="ট্র্যাক করুন">
                    <Truck className="w-4 h-4 text-primary" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
