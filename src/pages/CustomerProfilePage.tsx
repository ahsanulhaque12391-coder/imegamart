import { Helmet } from 'react-helmet-async';
import { useState, useEffect } from 'react';
import { getErrorMessage } from '@/lib/errors';
import { useNavigate, Link } from 'react-router-dom';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import { toast } from 'sonner';
import { Loader2, LogOut, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { cn } from '@/lib/utils';
import { normalizeBdPhone, BD_MOBILE_RE } from '@/lib/checkoutDraft';

interface ProfileOrder { status: string; total: number; createdAt: string }

const STATUS_TONE: Record<string, string> = {
  delivered: 'border-success/40 bg-success/5 text-success',
  cancelled: 'border-destructive/40 bg-destructive/5 text-destructive',
  returned: 'border-destructive/40 bg-destructive/5 text-destructive',
};

export default function CustomerProfilePage() {
  const { customer, loading: authLoading, updateProfile, logout } = useCustomerAuth();
  const navigate = useNavigate();
  const { t } = useI18n();
  const fmt = useFormat();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [saving, setSaving] = useState(false);
  const [orders, setOrders] = useState<ProfileOrder[]>([]);
  const [ordersState, setOrdersState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');

  useEffect(() => {
    if (!authLoading && !customer) navigate('/login');
  }, [authLoading, customer, navigate]);

  useEffect(() => {
    if (!customer) return;
    setName(customer.name || '');
    setPhone(customer.phone || '');
    setAddress(customer.address || '');
    // The previous list called the admin-only orders endpoint and could never load for
    // customers. Orders are now looked up the same way as the public tracking page.
    const clean = normalizeBdPhone(customer.phone || '');
    if (!BD_MOBILE_RE.test(clean)) { setOrdersState('done'); return; }
    setOrdersState('loading');
    fetch(`/api/track-order.php?${new URLSearchParams({ phone: clean })}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (res.status === 404) { setOrders([]); setOrdersState('done'); return; }
        if (!res.ok || !data.success) throw new Error(String(res.status));
        setOrders((data.orders || (data.order ? [data.order] : [])) as ProfileOrder[]);
        setOrdersState('done');
      })
      .catch(() => setOrdersState('error'));
  }, [customer]);

  if (authLoading) {
    return (
      <div className="container py-8" aria-busy="true" aria-live="polite">
        <div className="skeleton mb-4 h-8 w-48" />
        <div className="skeleton mb-3 h-12 w-full max-w-md" />
        <div className="skeleton mb-3 h-12 w-full max-w-md" />
        <div className="skeleton h-12 w-full max-w-md" />
      </div>
    );
  }
  if (!customer) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateProfile({ name, phone, address });
      toast.success('Profile updated');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
    setSaving(false);
  };

  const handleLogout = () => {
    logout();
    navigate('/');
    toast.success('Logged out');
  };

  return (
    <div className="container max-w-2xl space-y-6 py-6 md:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Helmet><title>My profile | I Mega Mart</title><meta name="robots" content="noindex, nofollow" /></Helmet>
          <h1>My profile</h1>
          <p className="text-[15px] text-muted-foreground">{customer.email}</p>
        </div>
        <Button variant="outline" onClick={handleLogout}><LogOut aria-hidden="true" />Log out</Button>
      </div>

      <section className="surface p-4 md:p-6" aria-labelledby="pf-details">
        <h2 id="pf-details" className="mb-4 text-lg font-semibold">Personal details</h2>
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label htmlFor="pf-name" className="field-label">Name</label>
            <input id="pf-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className="field-control" />
          </div>
          <div>
            <label htmlFor="pf-email" className="field-label">Email</label>
            <input id="pf-email" type="email" value={customer.email} disabled className="field-control" />
          </div>
          <div>
            <label htmlFor="pf-phone" className="field-label">Mobile number</label>
            <input id="pf-phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="field-control tabular-nums" placeholder="01XXXXXXXXX" />
          </div>
          <div>
            <label htmlFor="pf-address" className="field-label">Delivery address</label>
            <textarea id="pf-address" autoComplete="street-address" rows={3} value={address} onChange={(e) => setAddress(e.target.value)} className="field-control resize-y" />
          </div>
          <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" aria-hidden="true" />}Save</Button>
        </form>
      </section>

      <section className="surface p-4 md:p-6" aria-labelledby="pf-orders">
        <h2 id="pf-orders" className="mb-1 text-lg font-semibold">My orders</h2>
        <p className="mb-4 text-sm text-muted-foreground">Showing orders placed with your profile's mobile number.</p>
        {ordersState === 'loading' ? (
          <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label={t('misc.loading')} /></div>
        ) : ordersState === 'error' ? (
          <p className="text-[15px] text-muted-foreground">Could not load your orders. Check the <Link to="/track-order" className="tap-safe font-medium text-foreground underline underline-offset-4">Track order</Link> page.</p>
        ) : orders.length === 0 ? (
          <p className="text-[15px] text-muted-foreground">No orders found.</p>
        ) : (
          <ul className="space-y-2">
            {orders.map((o, i) => (
              <li key={i}>
                {/* The summary carries no order id (a phone number is not proof of identity): the tracking page asks for it. */}
                <Link to="/track-order" className="flex min-h-16 items-center justify-between gap-3 rounded-lg border border-border p-3 transition-colors hover:border-foreground/30">
                  <span>
                    <span className="block font-semibold">{new Date(o.createdAt).toLocaleDateString('bn-BD')}</span>
                    <span className="block text-sm text-muted-foreground">{fmt.price(Number(o.total))}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className={cn('rounded-md border px-2 py-1 text-sm font-medium', STATUS_TONE[o.status] || 'border-border bg-secondary text-foreground')}>{t(`track.${o.status}`)}</span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
