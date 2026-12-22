import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Banknote, CircleDollarSign, Loader2, PackageCheck, PiggyBank, RefreshCw, RotateCcw, ShoppingBag, TrendingUp,
  Truck, Wallet, XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getErrorMessage } from '@/lib/errors';
import { getAdminRoutes } from '@/lib/adminPath';
import { useSiteSettingsStore } from '@/lib/siteSettings';
import { listOrders, RANGE_PRESETS, STATUS_TABS, type OrderList } from './orders/ordersApi';
import { taka } from './orders/OrderCard';
import { authFetch } from '@/lib/apiFetch';
import { toast } from 'sonner';
import { Megaphone, Trash2 } from 'lucide-react';

// ─── Ad spend (hand-entered per day) ───
interface AdSpendRow { id: number; spendDate: string; platform: string; amount: number; note: string }
const AD_PLATFORMS: [string, string][] = [['facebook', 'Facebook / Meta'], ['tiktok', 'TikTok'], ['google', 'Google'], ['other', 'Other']];

/** Local calendar bounds for a Money period, YYYY-MM-DD; null = unbounded. */
function periodDates(period: string): { from: string | null; to: string | null } {
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = new Date();
  const shift = (n: number) => { const d = new Date(today); d.setDate(d.getDate() + n); return d; };
  switch (period) {
    case 'today': return { from: ymd(today), to: ymd(today) };
    case 'yesterday': return { from: ymd(shift(-1)), to: ymd(shift(-1)) };
    case 'last7': return { from: ymd(shift(-6)), to: ymd(today) };
    case 'last30': return { from: ymd(shift(-29)), to: ymd(today) };
    case 'this_month': return { from: ymd(new Date(today.getFullYear(), today.getMonth(), 1)), to: ymd(today) };
    case 'prev_month': return { from: ymd(new Date(today.getFullYear(), today.getMonth() - 1, 1)), to: ymd(new Date(today.getFullYear(), today.getMonth(), 0)) };
    default: return { from: null, to: null };
  }
}

async function loadAdSpend(period: string): Promise<{ rows: AdSpendRow[]; total: number }> {
  const { from, to } = periodDates(period);
  const q = new URLSearchParams();
  if (from) q.set('from', from);
  if (to) q.set('to', to);
  const res = await authFetch(`/api/admin/ad-spend.php?${q}`);
  if (!res.ok) throw new Error('Could not load ad spend');
  return res.json();
}

const PERIODS = ['today', 'yesterday', 'last7', 'last30', 'this_month', 'prev_month', 'all'];
const METHODS: [string, string][] = [['cod', 'Cash on delivery'], ['bkash', 'bKash'], ['nagad', 'Nagad'], ['rocket', 'Rocket'], ['upay', 'upay']];

/** One server summary per question; every number comes from orders-manage.php, as on the Orders page. */
async function summaryFor(range: string, extra: Record<string, string> = {}): Promise<OrderList> {
  const q = new URLSearchParams({ perPage: '1', ...extra });
  if (range !== 'all') q.set('range', range);
  return listOrders(q);
}

interface MoneyData {
  all: OrderList;
  byMethod: { method: string; label: string; data: OrderList }[];
}

function Card({ icon: Icon, tone, label, value, hint, to }: {
  icon: typeof Wallet; tone: string; label: string; value: string; hint?: string; to?: string;
}) {
  const body = (
    <>
      <div className={`mb-2 inline-flex h-9 w-9 items-center justify-center rounded-lg ${tone}`}><Icon className="h-4 w-4" aria-hidden="true" /></div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-bold tabular-nums leading-tight">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>}
    </>
  );
  const cls = 'block rounded-xl border bg-card p-3.5 shadow-sm transition-shadow';
  return to ? <Link to={to} className={`${cls} hover:shadow-md hover:border-primary/40`}>{body}</Link> : <div className={cls}>{body}</div>;
}

export default function AdminMoney() {
  const adminPath = useSiteSettingsStore((s) => s.settings.adminPath);
  const ordersHref = getAdminRoutes(adminPath).orders;
  const [period, setPeriod] = useState('this_month');
  const [data, setData] = useState<MoneyData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [ads, setAds] = useState<{ rows: AdSpendRow[]; total: number } | null>(null);
  const [adForm, setAdForm] = useState({ spendDate: periodDates('today').from || '', platform: 'facebook', amount: '', note: '' });
  const [adSaving, setAdSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadAdSpend(period).then((r) => { if (!cancelled) setAds(r); }).catch(() => { if (!cancelled) setAds({ rows: [], total: 0 }); });
    return () => { cancelled = true; };
  }, [period, reload]);

  const addAdSpend = async () => {
    const amount = parseFloat(adForm.amount);
    if (!adForm.spendDate || !(amount > 0)) { toast.error('Date and a positive amount are required'); return; }
    setAdSaving(true);
    try {
      const res = await authFetch('/api/admin/ad-spend.php', { method: 'POST', body: JSON.stringify({ ...adForm, amount }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error || 'Could not save');
      toast.success('Ad spend added');
      setAdForm((f) => ({ ...f, amount: '', note: '' }));
      setReload((n) => n + 1);
    } catch (err) {
      toast.error(getErrorMessage(err) || 'Could not save');
    } finally {
      setAdSaving(false);
    }
  };

  const removeAdSpend = async (id: number) => {
    if (!confirm('Remove this ad spend entry?')) return;
    const res = await authFetch(`/api/admin/ad-spend.php?id=${id}`, { method: 'DELETE' });
    if (res.ok) setReload((n) => n + 1); else toast.error('Could not remove');
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    Promise.all([
      summaryFor(period),
      ...METHODS.map(([method]) => summaryFor(period, { paymentMethod: method })),
    ])
      .then(([all, ...methods]) => {
        if (cancelled) return;
        setData({ all, byMethod: METHODS.map(([method, label], i) => ({ method, label, data: methods[i] })) });
      })
      .catch((err) => { if (!cancelled) setError(getErrorMessage(err) || 'Could not load the money summary.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [period, reload]);

  const link = (extra: Record<string, string> = {}) => {
    const q = new URLSearchParams(extra);
    if (period !== 'all') q.set('range', period);
    return `${ordersHref}?${q.toString()}`;
  };

  const s = data?.all.summary;
  const counts = data?.all.statusCounts ?? {};
  const delivered = counts.delivered ?? 0;
  const returned = counts.returned ?? 0;
  const cancelled = counts.cancelled ?? 0;
  const profit = data?.all.profit;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-heading font-bold">Money</h2>
          <p className="text-xs text-muted-foreground">By order date, Asia/Dhaka. Tap a card to see its orders.</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setReload((n) => n + 1)} disabled={loading}>
          <RefreshCw className={`mr-1 h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> Refresh
        </Button>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Period">
        {PERIODS.map((value) => (
          <button key={value} type="button" aria-pressed={period === value} onClick={() => setPeriod(value)}
            className={`h-9 rounded-full border px-3.5 text-xs font-medium transition-colors ${period === value ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-secondary'}`}>
            {RANGE_PRESETS.find((r) => r.value === value)?.label}
          </button>
        ))}
      </div>

      {error && <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">{error}</div>}

      {!data && loading ? (
        <div className="py-16 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" aria-label="Loading" /></div>
      ) : s && (
        <div className={`space-y-5 transition-opacity ${loading ? 'opacity-60' : ''}`}>
          <section>
            <h3 className="mb-2 text-sm font-semibold">Overview</h3>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Card icon={ShoppingBag} tone="bg-blue-50 text-blue-600" label="Orders" value={String(s.orderCount)} to={link()} />
              <Card icon={CircleDollarSign} tone="bg-violet-50 text-violet-600" label="Order value" value={taka(s.placedValue)} hint="Everything ordered, confirmed or not" />
              <Card icon={TrendingUp} tone="bg-sky-50 text-sky-600" label="Average order" value={taka(s.orderCount ? s.placedValue / s.orderCount : 0)} />
              <Card icon={PiggyBank} tone={profit?.available && profit.grossProfit < 0 ? 'bg-rose-50 text-rose-600' : 'bg-green-50 text-green-600'}
                label="Gross profit" value={profit?.available ? taka(profit.grossProfit) : '—'}
                hint={profit?.available ? (profit.ordersMissingCost ? `${profit.ordersMissingCost} orders lack a cost price` : 'Confirmed orders: goods sold − goods cost') : 'Add cost prices to products'} />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
              <Card icon={Megaphone} tone="bg-orange-50 text-orange-600" label="Ad spend" value={taka(ads?.total ?? 0)} hint={`${ads?.rows.length ?? 0} entries in this period`} />
              <Card icon={PiggyBank} tone={profit?.available && profit.grossProfit - (ads?.total ?? 0) < 0 ? 'bg-rose-50 text-rose-600' : 'bg-green-50 text-green-600'}
                label="Net profit" value={profit?.available ? taka(profit.grossProfit - (ads?.total ?? 0)) : '—'} hint="Gross profit − ad spend" />
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold">Ad spend</h3>
            <div className="rounded-xl border bg-card p-3.5 shadow-sm">
              <div className="grid gap-2 sm:grid-cols-[auto_auto_1fr_1fr_auto]">
                <input type="date" aria-label="Date" value={adForm.spendDate} onChange={(e) => setAdForm({ ...adForm, spendDate: e.target.value })} className="h-10 rounded-lg border bg-background px-3 text-sm" />
                <select aria-label="Platform" value={adForm.platform} onChange={(e) => setAdForm({ ...adForm, platform: e.target.value })} className="h-10 rounded-lg border bg-background px-3 text-sm">
                  {AD_PLATFORMS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <input type="number" min="1" step="0.01" inputMode="decimal" aria-label="Amount (BDT)" placeholder="Amount ৳" value={adForm.amount} onChange={(e) => setAdForm({ ...adForm, amount: e.target.value })} className="h-10 rounded-lg border bg-background px-3 text-sm" />
                <input aria-label="Note" placeholder="Note (campaign name)" value={adForm.note} onChange={(e) => setAdForm({ ...adForm, note: e.target.value })} className="h-10 rounded-lg border bg-background px-3 text-sm" />
                <Button size="sm" className="h-10" onClick={addAdSpend} disabled={adSaving}>{adSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'Add'}</Button>
              </div>
              <p className="mt-1.5 text-[11px] text-muted-foreground">Enter what you paid Facebook, TikTok or Google each day (in Taka). Net profit above subtracts it from gross profit for the same period.</p>
              {ads && ads.rows.length > 0 && (
                <ul className="mt-3 divide-y text-sm">
                  {ads.rows.map((r) => (
                    <li key={r.id} className="flex items-center gap-3 py-2">
                      <span className="w-24 shrink-0 tabular-nums text-muted-foreground">{r.spendDate}</span>
                      <span className="w-28 shrink-0">{AD_PLATFORMS.find(([v]) => v === r.platform)?.[1] ?? r.platform}</span>
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">{r.note}</span>
                      <span className="shrink-0 font-semibold tabular-nums">{taka(r.amount)}</span>
                      <button type="button" onClick={() => removeAdSpend(r.id)} aria-label={`Remove ${r.spendDate} ${r.platform} ad spend`} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold">Cash flow</h3>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Card icon={Wallet} tone="bg-emerald-50 text-emerald-600" label="Money received" value={taka(s.paidValue)} hint="Paid orders" to={link({ paymentStatus: 'paid' })} />
              <Card icon={Truck} tone="bg-amber-50 text-amber-600" label="COD still to collect" value={taka(s.pendingCod)} hint="Confirmed orders, not income until delivered" to={link({ paymentMethod: 'cod', settlement: 'not_collected' })} />
              <Card icon={Banknote} tone="bg-teal-50 text-teal-600" label="COD received by shop" value={taka(s.settledToMerchant)} to={link({ paymentMethod: 'cod', settlement: 'settled_to_merchant' })} />
              <Card icon={RotateCcw} tone="bg-rose-50 text-rose-600" label="Refunded" value={taka(s.refundedValue)} to={link({ paymentStatus: 'refunded' })} />
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold">By payment method</h3>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              {data.byMethod.map(({ method, label, data: m }) => (
                <Link key={method} to={link({ paymentMethod: method })} className="block rounded-xl border bg-card p-3.5 shadow-sm transition-shadow hover:border-primary/40 hover:shadow-md">
                  <p className="text-sm font-semibold">{label}</p>
                  <p className="mt-1 text-lg font-bold tabular-nums">{taka(m.summary.placedValue)}</p>
                  <p className="text-[11px] text-muted-foreground">{m.summary.orderCount} orders · received {taka(m.summary.paidValue + (method === 'cod' ? m.summary.settledToMerchant : 0))}</p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${s.placedValue ? Math.round((m.summary.placedValue / s.placedValue) * 100) : 0}%` }} />
                  </div>
                </Link>
              ))}
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold">Orders by status</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
              {STATUS_TABS.filter((t) => t.value !== 'all').map((t) => (
                <Link key={t.value} to={link({ status: t.value })} className="block rounded-xl border bg-card p-3 text-center shadow-sm transition-shadow hover:border-primary/40 hover:shadow-md">
                  <p className="text-xl font-bold tabular-nums">{counts[t.value] ?? 0}</p>
                  <p className="text-[11px] text-muted-foreground">{t.label}</p>
                </Link>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3">
              <Card icon={PackageCheck} tone="bg-green-50 text-green-600" label="Delivery success"
                value={delivered + returned ? `${Math.round((delivered / (delivered + returned)) * 100)}%` : '—'} hint={`${delivered} delivered · ${returned} returned`} />
              <Card icon={XCircle} tone="bg-red-50 text-red-600" label="Cancelled"
                value={s.orderCount ? `${Math.round((cancelled / (counts.all || s.orderCount)) * 100)}%` : '—'} hint={`${cancelled} of ${counts.all ?? s.orderCount} orders`} to={link({ status: 'cancelled' })} />
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
