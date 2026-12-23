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
import { authFetch } from '@/lib/apiFetch';
import { areaLabelEn } from '@/lib/areas';
import { districtLabelEn } from '@/lib/districts';

interface ProfileOrder {
  orderId: string; status: string; createdAt: string;
  subtotal: number; delivery: number; discount: number; total: number;
  payment: string; paymentStatus: string;
  address: string; deliveryArea: string; district: string;
  courierName: string | null; trackingNumber: string | null;
  items: { product_name: string; variant: string | null; quantity: number; total: number }[];
}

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
    setAddress(customer.address || '');
    // The session is SMS-verified, so the server returns every order placed with this number, in full.
    setOrdersState('loading');
    authFetch('/api/customer-auth.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'orders' }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(String(res.status));
        setOrders(data.orders as ProfileOrder[]);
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
      await updateProfile({ name, address });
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
    <div data-clarity-mask="True" className="container max-w-2xl space-y-6 py-6 md:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Helmet><title>My profile | I Mega Mart</title><meta name="robots" content="noindex, nofollow" /></Helmet>
          <h1>My profile</h1>
          <p className="text-[15px] tabular-nums text-muted-foreground">{customer.phone}</p>
        </div>
        <Button variant="outline" onClick={handleLogout}><LogOut aria-hidden="true" />Log out</Button>
      </div>

      <section className="surface p-4 md:p-6" aria-labelledby="pf-details">
        <h2 id="pf-details" className="mb-4 text-lg font-semibold">Personal details</h2>
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label htmlFor="pf-name" className="field-label">Name</label>
            <input id="pf-name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} className="field-control" />
            {!customer.name && <p className="mt-1 text-sm text-muted-foreground">Please add your name.</p>}
          </div>
          <div>
            <label htmlFor="pf-phone" className="field-label">Mobile number</label>
            {/* The login number; signing in with another number opens that account. */}
            <input id="pf-phone" type="tel" value={customer.phone} disabled className="field-control tabular-nums" />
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
        <p className="mb-4 text-sm text-muted-foreground">All orders placed with {customer.phone}.</p>
        {ordersState === 'loading' ? (
          <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label={t('misc.loading')} /></div>
        ) : ordersState === 'error' ? (
          <p className="text-[15px] text-muted-foreground">Could not load your orders. Check the <Link to="/track-order" className="tap-safe font-medium text-foreground underline underline-offset-4">Track order</Link> page.</p>
        ) : orders.length === 0 ? (
          <p className="text-[15px] text-muted-foreground">No orders found.</p>
        ) : (
          <ul className="space-y-2">
            {orders.map((o) => (
              <li key={o.orderId}>
                <details className="group rounded-lg border border-border">
                  <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 p-3">
                    <span>
                      <span className="block font-semibold tabular-nums">#{o.orderId}</span>
                      <span className="block text-sm text-muted-foreground">{new Date(o.createdAt).toLocaleDateString('bn-BD')} · {fmt.price(Number(o.total))}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className={cn('rounded-md border px-2 py-1 text-sm font-medium', STATUS_TONE[o.status] || 'border-border bg-secondary text-foreground')}>{t(`track.${o.status}`)}</span>
                      <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
                    </span>
                  </summary>
                  <div className="space-y-3 border-t border-border p-3 text-[15px]">
                    <ul className="space-y-1">
                      {o.items.map((it, i) => (
                        <li key={i} className="flex justify-between gap-3">
                          <span>{it.product_name}{it.variant ? ` (${it.variant})` : ''} × {it.quantity}</span>
                          <span className="tabular-nums">{fmt.price(Number(it.total))}</span>
                        </li>
                      ))}
                    </ul>
                    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                      <dt className="text-muted-foreground">Delivery</dt><dd className="text-right tabular-nums">{fmt.price(Number(o.delivery))}</dd>
                      {Number(o.discount) > 0 && <><dt className="text-muted-foreground">Discount</dt><dd className="text-right tabular-nums">−{fmt.price(Number(o.discount))}</dd></>}
                      <dt className="font-semibold">Total</dt><dd className="text-right font-semibold tabular-nums">{fmt.price(Number(o.total))}</dd>
                      <dt className="text-muted-foreground">Payment</dt><dd className="text-right">{o.payment}{o.paymentStatus ? ` · ${o.paymentStatus}` : ''}</dd>
                      {o.trackingNumber && <><dt className="text-muted-foreground">Courier</dt><dd className="text-right">{o.courierName} · {o.trackingNumber}</dd></>}
                      <dt className="text-muted-foreground">Address</dt><dd className="text-right">{[o.address, areaLabelEn(o.deliveryArea), districtLabelEn(o.district)].filter(Boolean).join(', ')}</dd>
                    </dl>
                    <Link to={`/track-order?oid=${encodeURIComponent(o.orderId)}`} className="tap-safe inline-flex font-medium underline underline-offset-4">Track this order</Link>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
