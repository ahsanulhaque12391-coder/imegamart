import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, ChevronLeft, Trash2, ChevronRight, ChevronsLeft, ChevronsRight, Download, Eye, Loader2, RefreshCw, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { hasAdminRole } from '@/lib/adminAuth';
import { authFetch } from '@/lib/apiFetch';
import { getErrorMessage } from '@/lib/errors';
import { saveBlob } from '@/lib/csv';
import { getCourierConfig, fetchCourierConfig } from '@/lib/courierConfig';
import { updateOrder, deleteOrder } from '@/services/api';
import { PaymentMethodName } from '@/components/payment/PaymentLogo';
import OrderDetailPanel from './orders/OrderDetailPanel';
import { loadTrust, TrustBadge, type Trust } from './orders/CustomerTrust';
import {
  listOrders, bulkUpdateOrders, updateOrderState, deleteCancelledOrders,
  FULFILMENT_LABELS, PAYMENT_STATUS_LABELS, SETTLEMENT_LABELS, STATUS_TABS, RANGE_PRESETS, DATE_BASES, SORTS,
  type OrderList, type OrderDetail, type Fulfilment, type BulkResult,
} from './orders/ordersApi';

async function sendToCourierApi(courierName: string, orderId: string, orderData: Record<string, unknown>) {
  const res = await authFetch('/api/courier/courier.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'create_order', courier_name: courierName, order_id: orderId, order_data: orderData }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || 'Courier API error');
  return json.data;
}

/** Every filter lives in the URL: reload, back/forward and shared links keep it. */
const FILTER_KEYS = ['status', 'search', 'range', 'from', 'to', 'dateBasis', 'paymentStatus', 'paymentMethod', 'settlement', 'sort', 'dir'] as const;
const PER_PAGE = [25, 50, 100];
const BULK_TARGETS: Fulfilment[] = ['confirmed', 'processing', 'ready_to_ship', 'dispatched', 'delivered', 'cancelled'];

const taka = (n: number) => `৳${Number(n || 0).toLocaleString('en-IN')}`;

const fulfilmentTone: Record<Fulfilment, string> = {
  received: 'bg-amber-100 text-amber-800',
  confirmed: 'bg-blue-100 text-blue-800',
  processing: 'bg-purple-100 text-purple-800',
  ready_to_ship: 'bg-cyan-100 text-cyan-800',
  dispatched: 'bg-indigo-100 text-indigo-800',
  delivered: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-red-100 text-red-800',
  returned: 'bg-gray-100 text-gray-800',
};

type Risk = 'safe' | 'medium' | 'high';

export default function AdminOrders() {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<OrderList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkTo, setBulkTo] = useState<Fulfilment>('confirmed');
  const [bulkReason, setBulkReason] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResult, setBulkResult] = useState<BulkResult | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [searchText, setSearchText] = useState(params.get('search') ?? '');
  const [risk, setRisk] = useState<Record<string, Risk>>({});
  const [trust, setTrust] = useState<Record<string, Trust | null>>({});
  const [purging, setPurging] = useState(false);
  const [courierConfig, setCourierConfig] = useState(getCourierConfig());
  const canManage = hasAdminRole('admin', 'moderator');

  const page = Math.max(1, Number(params.get('page') || 1) || 1);
  const perPage = PER_PAGE.includes(Number(params.get('perPage'))) ? Number(params.get('perPage')) : 25;
  const activeStatus = params.get('status') || 'all';
  const range = params.get('range') || 'all';

  const setFilter = useCallback((patch: Record<string, string | null>, keepPage = false) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === '') next.delete(key);
        else next.set(key, value);
      }
      if (!keepPage) next.delete('page');
      return next;
    }, { replace: true });
    setSelected(new Set());
    setBulkResult(null);
  }, [setParams]);

  // Search is server-side; wait for a pause in typing.
  useEffect(() => {
    const current = params.get('search') ?? '';
    if (searchText.trim() === current) return;
    const timer = window.setTimeout(() => setFilter({ search: searchText.trim() || null }), 350);
    return () => window.clearTimeout(timer);
  }, [searchText, params, setFilter]);

  const query = useMemo(() => {
    const q = new URLSearchParams();
    for (const key of FILTER_KEYS) {
      const value = params.get(key);
      if (value) q.set(key, value);
    }
    q.set('page', String(page));
    q.set('perPage', String(perPage));
    return q;
  }, [params, page, perPage]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    listOrders(query)
      .then((result) => { if (!cancelled) setData(result); })
      .catch((err) => { if (!cancelled) setError(getErrorMessage(err) || 'অর্ডার লোড করা যায়নি।'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [query, reload]);

  useEffect(() => { fetchCourierConfig().then(setCourierConfig).catch(() => {}); }, []);

  // Courier-history risk for the phones on this page (display only — it is
  // not a filter, because the server cannot filter on it).
  useEffect(() => {
    const phones = [...new Set((data?.rows ?? []).map((r) => r.customerPhone).filter((p) => /^01[3-9]\d{8}$/.test(p) && !risk[p]))];
    phones.forEach(async (phone) => {
      try {
        const res = await fetch('/api/fraud-check.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone }) });
        if (!res.ok) return;
        const json = await res.json();
        if (json?.riskLevel) setRisk((prev) => (prev[phone] ? prev : { ...prev, [phone]: json.riskLevel }));
      } catch { /* the badge simply stays empty */ }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // Courier trust (Steadfast delivery ratio + Pathao rating) for each phone,
  // one at a time so a page of 100 orders does not burst the courier APIs.
  useEffect(() => {
    let stop = false;
    const phones = [...new Set((data?.rows ?? []).map((r) => r.customerPhone).filter((p) => /^01[3-9]\d{8}$/.test(p)))];
    (async () => {
      for (const phone of phones) {
        const t = await loadTrust(phone);
        if (stop) return;
        setTrust((prev) => (phone in prev ? prev : { ...prev, [phone]: t }));
      }
    })();
    return () => { stop = true; };
  }, [data]);

  const handleDeleteCancelled = async () => {
    const n = data?.statusCounts?.cancelled ?? 0;
    if (purging || !window.confirm(`সব বাতিল অর্ডার${n ? ` (${n}টি)` : ''} স্থায়ীভাবে মুছে ফেলবেন? এটি আর ফেরানো যাবে না।`)) return;
    setPurging(true);
    try {
      const { deleted } = await deleteCancelledOrders();
      toast.success(`${deleted}টি বাতিল অর্ডার মুছে ফেলা হয়েছে।`);
      setSelected(new Set());
      setReload((x) => x + 1);
    } catch (err) {
      toast.error(getErrorMessage(err) || 'মুছে ফেলা যায়নি।');
    } finally {
      setPurging(false);
    }
  };

  const permissions = data?.permissions;
  const rows = data?.rows ?? [];
  const allOnPageSelected = rows.length > 0 && rows.every((r) => selected.has(r.orderId));

  const handleExport = async () => {
    setExporting(true);
    try {
      const p = new URLSearchParams(query);
      p.delete('page');
      p.delete('perPage');
      p.set('action', 'export');
      const res = await authFetch(`/api/admin/orders-manage.php?${p.toString()}`);
      if (!res.ok || !(res.headers.get('Content-Type') || '').includes('text/csv')) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || `HTTP ${res.status}`);
      }
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'orders.csv';
      saveBlob(await res.blob(), name);
      toast.success(`CSV ডাউনলোড হয়েছে — এই ফিল্টারের ${data?.summary.orderCount ?? ''}টি অর্ডার।`);
    } catch (err) {
      toast.error('এক্সপোর্ট ব্যর্থ: ' + getErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const handleBulk = async () => {
    if (selected.size === 0 || bulkBusy) return;
    if (bulkTo === 'cancelled' && !window.confirm(`${selected.size}টি অর্ডার বাতিল করবেন?`)) return;
    setBulkBusy(true);
    try {
      const result = await bulkUpdateOrders([...selected], 'fulfilment', bulkTo, bulkReason.trim() || 'bulk action');
      setBulkResult(result);
      if (result.failed === 0) toast.success(`${result.succeeded}টি অর্ডার আপডেট হয়েছে`);
      else toast.warning(`${result.succeeded}টি আপডেট হয়েছে, ${result.failed}টি হয়নি — কারণ নিচে দেখুন`);
      setSelected(new Set());
      setReload((n) => n + 1);
    } catch (err) {
      toast.error('একসাথে আপডেট ব্যর্থ: ' + getErrorMessage(err));
    } finally {
      setBulkBusy(false);
    }
  };

  const handleSendToCourier = async (order: OrderDetail, courier: 'pathao' | 'steadfast' | 'redx') => {
    const codAmount = order.payment === 'cod' && order.paymentStatus !== 'paid' ? order.total : 0;
    const orderData: Record<string, unknown> = {
      recipient_name: order.customerName,
      recipient_phone: order.customerPhone,
      recipient_address: `${order.address}, ${order.district}`,
      cod_amount: codAmount,
      amount_to_collect: codAmount,
      invoice: order.orderId,
      merchant_order_id: order.orderId,
      note: `Order ${order.orderId}`,
      special_instruction: `Order ${order.orderId}`,
      district: order.district,
      // Pathao required defaults
      delivery_type: 48,
      item_type: 2,
      item_quantity: order.items.reduce((n, i) => n + i.quantity, 0) || 1,
      item_weight: 0.5,
      item_description: `Order ${order.orderId}`,
    };
    const label = courier === 'pathao' ? 'Pathao' : courier === 'steadfast' ? 'Steadfast' : 'RedX';
    try {
      const result = await sendToCourierApi(courier, order.orderId, orderData);
      const trackingId = result?.consignment_id || result?.tracking_code || result?.tracking_id;
      // Never invent a tracking number: without one the booking is not confirmed.
      if (!trackingId) throw new Error('কুরিয়ার কোনো ট্র্যাকিং নম্বর দেয়নি — কুরিয়ার প্যানেলে যাচাই করুন।');
      await updateOrder(order.orderId, { trackingNumber: String(trackingId), courierName: label });
      if (order.nextFulfilment.includes('dispatched')) {
        await updateOrderState({ orderId: order.orderId, dimension: 'fulfilment', to: 'dispatched', reason: `${label}: ${trackingId}` });
      } else {
        toast.info('কুরিয়ার বুক হয়েছে। অবস্থা “পাঠানোর জন্য প্রস্তুত” করে তারপর “কুরিয়ারে পাঠানো” করুন।');
      }
      toast.success(`${label} — ${order.orderId} — ট্র্যাকিং: ${trackingId}`);
      setReload((n) => n + 1);
    } catch (err) {
      toast.error(`কুরিয়ার: ${getErrorMessage(err)}`);
    }
  };

  const handleDelete = async (orderId: string): Promise<boolean> => {
    if (!window.confirm(`অর্ডার ${orderId} মুছে ফেলতে চান? স্টক ফেরত আসবে।`)) return false;
    try {
      await deleteOrder(orderId);
      toast.success(`অর্ডার ${orderId} মুছে ফেলা হয়েছে`);
      setReload((n) => n + 1);
      return true;
    } catch (err) {
      toast.error('মুছতে সমস্যা: ' + getErrorMessage(err));
      return false;
    }
  };

  const sortValue = `${params.get('sort') || 'created_at'}:${params.get('dir') || 'desc'}`;
  const basis = params.get('dateBasis') || 'placed';
  const basisKey = (basis === 'closed' ? 'placed' : basis) as keyof NonNullable<typeof rows[number]['dhaka']>;
  const totalPages = Math.max(1, data?.totalPages ?? 1);
  const goPage = (n: number) => setFilter({ page: String(Math.min(Math.max(1, n), totalPages)) }, true);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-heading font-bold">অর্ডার {data ? `(${data.summary.orderCount})` : ''}</h2>
        <div className="flex flex-wrap justify-end gap-2">
          {permissions?.export && (
            <Button size="sm" variant="outline" onClick={handleExport} disabled={exporting || !data || data.summary.orderCount === 0}
              title="এই ফিল্টারের সব অর্ডার (সব পাতা), সর্বোচ্চ ২০,০০০">
              {exporting ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="mr-1 h-4 w-4" aria-hidden="true" />}
              CSV Export
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => setReload((n) => n + 1)} disabled={loading}>
            <RefreshCw className={`mr-1 h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> রিফ্রেশ
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative sm:col-span-2">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <label htmlFor="order-search" className="sr-only">অর্ডার খুঁজুন</label>
          <input id="order-search" value={searchText} onChange={(e) => setSearchText(e.target.value)}
            placeholder="অর্ডার নম্বর, নাম, ফোন বা ইমেইল…"
            className="w-full rounded-lg border py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-1 focus:ring-primary" />
        </div>
        <select aria-label="সময়সীমা" value={range} onChange={(e) => setFilter({ range: e.target.value === 'all' ? null : e.target.value, ...(e.target.value !== 'custom' ? { from: null, to: null } : {}) })}
          className="rounded-lg border bg-background px-3 py-2 text-sm">
          {RANGE_PRESETS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
        <select aria-label="কোন তারিখ ধরে" value={basis} onChange={(e) => setFilter({ dateBasis: e.target.value === 'placed' ? null : e.target.value })}
          className="rounded-lg border bg-background px-3 py-2 text-sm">
          {DATE_BASES.map((b) => <option key={b.value} value={b.value}>তারিখ: {b.label}</option>)}
        </select>
        {range === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <label className="text-sm" htmlFor="order-from">থেকে</label>
            <input id="order-from" type="date" value={params.get('from') ?? ''} onChange={(e) => setFilter({ from: e.target.value || null })}
              className="rounded-lg border bg-background px-3 py-2 text-sm" />
            <label className="text-sm" htmlFor="order-to">পর্যন্ত (সহ)</label>
            <input id="order-to" type="date" value={params.get('to') ?? ''} onChange={(e) => setFilter({ to: e.target.value || null })}
              className="rounded-lg border bg-background px-3 py-2 text-sm" />
          </div>
        )}
        <select aria-label="পেমেন্টের অবস্থা" value={params.get('paymentStatus') ?? ''} onChange={(e) => setFilter({ paymentStatus: e.target.value || null })}
          className="rounded-lg border bg-background px-3 py-2 text-sm">
          <option value="">সব পেমেন্ট অবস্থা</option>
          {Object.entries(PAYMENT_STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select aria-label="পেমেন্ট পদ্ধতি" value={params.get('paymentMethod') ?? ''} onChange={(e) => setFilter({ paymentMethod: e.target.value || null })}
          className="rounded-lg border bg-background px-3 py-2 text-sm">
          <option value="">সব পেমেন্ট পদ্ধতি</option>
          <option value="cod">ক্যাশ অন ডেলিভারি</option>
          <option value="bkash">bKash</option>
          <option value="nagad">Nagad</option>
          <option value="rocket">Rocket</option>
          <option value="upay">upay</option>
        </select>
        <select aria-label="COD সেটেলমেন্ট" value={params.get('settlement') ?? ''} onChange={(e) => setFilter({ settlement: e.target.value || null })}
          className="rounded-lg border bg-background px-3 py-2 text-sm">
          <option value="">সব সেটেলমেন্ট</option>
          {Object.entries(SETTLEMENT_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select aria-label="সাজানো" value={sortValue} onChange={(e) => { const [sort, dir] = e.target.value.split(':'); setFilter({ sort: sort === 'created_at' ? null : sort, dir: dir === 'desc' ? null : dir }); }}
          className="rounded-lg border bg-background px-3 py-2 text-sm">
          {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      </div>

      {/* Status tabs — counts ignore only the status filter */}
      <div>
        <div className="flex gap-1 overflow-x-auto pb-1 scrollbar-hide" role="group" aria-label="অবস্থা অনুযায়ী">
          {STATUS_TABS.map((tab) => (
            <button key={tab.value} type="button" aria-pressed={activeStatus === tab.value}
              onClick={() => setFilter({ status: tab.value === 'all' ? null : tab.value })}
              className={`min-h-9 shrink-0 rounded-md px-3 text-xs font-medium transition-colors ${activeStatus === tab.value ? 'bg-primary text-primary-foreground' : 'bg-secondary hover:bg-secondary/80'}`}>
              {tab.label} ({data?.statusCounts?.[tab.value] ?? 0})
            </button>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-muted-foreground">
          ট্যাবের সংখ্যা: তারিখ, সার্চ ও পেমেন্টের ফিল্টার মেনে পুরো ডেটা থেকে (অবস্থার ফিল্টার বাদে)। নিচের মোট ও টাকার হিসাব: নির্বাচিত ট্যাবসহ সব ফিল্টারের পুরো ফলাফল — শুধু এই পাতার নয়। সময়: Asia/Dhaka।
        </p>
      </div>

      {/* Full-result summary */}
      {data && (
        <dl className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-6">
          {[
            ['অর্ডার', String(data.summary.orderCount)],
            ['মোট অর্ডার মূল্য', taka(data.summary.placedValue)],
            ['পরিশোধিত', taka(data.summary.paidValue)],
            ['বাকি COD (আয় নয়)', taka(data.summary.pendingCod)],
            ['দোকানে জমা (COD)', taka(data.summary.settledToMerchant)],
            ['ফেরত দেওয়া', taka(data.summary.refundedValue)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border bg-card p-2.5">
              <dt className="text-[11px] text-muted-foreground">{label}</dt>
              <dd className="text-sm font-bold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      {/* Profit, on its own row — it answers a different question from the
          money tiles above, and it covers a different set of orders. */}
      {data?.profit?.available && (
        <div className="rounded-xl border bg-card p-3">
          <dl className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {[
              ['পণ্যের বিক্রি (ছাড় বাদে)', taka(data.profit.goodsRevenue)],
              ['পণ্যের ক্রয়মূল্য', taka(data.profit.goodsCost)],
              ['মোট লাভ', taka(data.profit.grossProfit)],
            ].map(([label, value], i) => (
              <div key={label}>
                <dt className="text-[11px] text-muted-foreground">{label}</dt>
                <dd className={`text-sm font-bold tabular-nums ${i === 2 ? (data.profit!.grossProfit >= 0 ? 'text-success' : 'text-destructive') : ''}`}>
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-[11px] leading-snug text-muted-foreground">
            {data.profit.ordersCosted}টি অর্ডারের হিসাব। ডেলিভারি চার্জ ধরা হয়নি — কুরিয়ার কত নেয় তা
            সাইটে রাখা হয় না, তাই ধরলে লাভটা বানানো হতো। বাতিল ও ফেরত অর্ডার বাদ।
          </p>
          {data.profit.ordersMissingCost > 0 && (
            <p className="mt-1.5 flex items-start gap-1.5 text-[11px] font-medium leading-snug text-warning">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {data.profit.ordersMissingCost}টি অর্ডার এই হিসাবের বাইরে — ওগুলোর কোনো পণ্যের ক্রয়মূল্য বসানো নেই।
              Products-এ ক্রয়মূল্য দিলে পরের অর্ডারগুলো হিসাবে আসবে।
            </p>
          )}
        </div>
      )}

      {activeStatus === 'cancelled' && permissions?.delete && rows.length > 0 && (
        <div className="flex justify-end">
          <Button size="sm" variant="destructive" onClick={handleDeleteCancelled} disabled={purging}>
            {purging ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />}
            সব বাতিল অর্ডার মুছুন
          </Button>
        </div>
      )}

      {/* Bulk actions */}
      {permissions?.bulk && selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/20 bg-primary/5 px-3 py-2">
          <span className="text-sm font-medium">{selected.size}টি নির্বাচিত</span>
          <label htmlFor="bulk-to" className="text-sm">অবস্থা করুন:</label>
          <select id="bulk-to" value={bulkTo} onChange={(e) => setBulkTo(e.target.value as Fulfilment)} className="rounded-lg border bg-background px-2 py-1.5 text-sm">
            {BULK_TARGETS.filter((to) => to !== 'dispatched' || permissions.dispatch).map((to) => <option key={to} value={to}>{FULFILMENT_LABELS[to]}</option>)}
          </select>
          <label htmlFor="bulk-reason" className="sr-only">কারণ</label>
          <input id="bulk-reason" value={bulkReason} onChange={(e) => setBulkReason(e.target.value)} placeholder="কারণ (ঐচ্ছিক)" maxLength={200}
            className="min-w-0 flex-1 rounded-lg border bg-background px-2 py-1.5 text-sm" />
          <Button size="sm" onClick={handleBulk} disabled={bulkBusy}>
            {bulkBusy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" />} প্রয়োগ করুন
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>বাতিল</Button>
          <p className="basis-full text-[11px] text-muted-foreground">প্রতিটি অর্ডারের বর্তমান অবস্থা থেকে যে পরিবর্তন বৈধ, শুধু সেটিই হবে; বাকিগুলো কারণসহ আলাদা দেখানো হবে।</p>
        </div>
      )}
      {bulkResult && bulkResult.failed > 0 && (
        <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
          <p className="font-medium">{bulkResult.succeeded}টি আপডেট হয়েছে, {bulkResult.failed}টি হয়নি:</p>
          <ul className="mt-1 list-disc pl-5">
            {bulkResult.results.filter((r) => !r.ok).map((r) => <li key={r.orderId}><span className="font-mono">{r.orderId}</span> — {r.error}</li>)}
          </ul>
          <Button size="sm" variant="ghost" className="mt-1" onClick={() => setBulkResult(null)}>ঠিক আছে</Button>
        </div>
      )}

      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          {error} <Button size="sm" variant="outline" className="ml-2" onClick={() => setReload((n) => n + 1)}>আবার চেষ্টা করুন</Button>
        </div>
      ) : !data && loading ? (
        <div className="py-12 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" aria-label="লোড হচ্ছে" /></div>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border bg-secondary/20 py-12 text-center">
          <p className="text-sm text-muted-foreground">এই ফিল্টারে কোনো অর্ডার নেই।</p>
        </div>
      ) : (
        <div className={`overflow-x-auto rounded-lg border bg-background ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-secondary/30 text-left text-xs text-muted-foreground">
                {permissions?.bulk && (
                  <th className="w-10 px-3 py-2.5">
                    <input type="checkbox" aria-label="এই পাতার সব অর্ডার নির্বাচন" checked={allOnPageSelected}
                      onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((r) => r.orderId)) : new Set())} />
                  </th>
                )}
                <th className="px-3 py-2.5 font-medium">অর্ডার</th>
                <th className="px-3 py-2.5 font-medium">গ্রাহক</th>
                <th className="px-3 py-2.5 font-medium">মোট</th>
                <th className="px-3 py-2.5 font-medium">পেমেন্ট</th>
                <th className="px-3 py-2.5 font-medium">অবস্থা</th>
                <th className="px-3 py-2.5 font-medium">COD সেটেলমেন্ট</th>
                <th className="px-3 py-2.5 font-medium">{DATE_BASES.find((b) => b.value === basis)?.label}</th>
                <th className="px-3 py-2.5 font-medium">ঝুঁকি</th>
                <th className="px-3 py-2.5 font-medium"><span className="sr-only">বিস্তারিত</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((order) => (
                <tr key={order.orderId} className={`border-b last:border-0 hover:bg-secondary/20 ${selected.has(order.orderId) ? 'bg-primary/5' : ''}`}>
                  {permissions?.bulk && (
                    <td className="px-3 py-2.5">
                      <input type="checkbox" aria-label={`${order.orderId} নির্বাচন`} checked={selected.has(order.orderId)}
                        onChange={(e) => setSelected((prev) => { const next = new Set(prev); if (e.target.checked) next.add(order.orderId); else next.delete(order.orderId); return next; })} />
                    </td>
                  )}
                  <td className="px-3 py-2.5 font-mono text-xs font-medium">{order.orderId}</td>
                  <td className="px-3 py-2.5">
                    <span className="block font-medium">{order.customerName}</span>
                    <span className="block text-xs tabular-nums text-muted-foreground">{order.customerPhone}</span>
                    {/^01[3-9]\d{8}$/.test(order.customerPhone) && <TrustBadge trust={trust[order.customerPhone]} />}
                  </td>
                  <td className="px-3 py-2.5 font-medium tabular-nums">{taka(order.total)}</td>
                  <td className="px-3 py-2.5">
                    <PaymentMethodName method={order.payment} codLabel="COD" className="text-xs font-medium" />
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">{PAYMENT_STATUS_LABELS[order.paymentStatus] ?? order.paymentStatus}</span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${fulfilmentTone[order.fulfilment]}`}>{FULFILMENT_LABELS[order.fulfilment]}</span>
                    {order.tracking && <span className="mt-0.5 block text-[11px] text-muted-foreground">{order.courier}: {order.tracking}</span>}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-muted-foreground">{order.payment === 'cod' ? SETTLEMENT_LABELS[order.settlement] ?? order.settlement : '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-xs tabular-nums text-muted-foreground">{order.dhaka?.[basisKey] || '—'}</td>
                  <td className="px-3 py-2.5 text-[11px]">
                    {risk[order.customerPhone] === 'high' ? <span className="rounded-full bg-destructive/10 px-2 py-0.5 font-medium text-destructive">উচ্চ</span>
                      : risk[order.customerPhone] === 'medium' ? <span className="rounded-full bg-yellow-100 px-2 py-0.5 font-medium text-yellow-800">মাঝারি</span>
                      : risk[order.customerPhone] === 'safe' ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800">নিরাপদ</span>
                      : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-3 py-2.5">
                    <button type="button" onClick={() => setDetailId(order.orderId)} aria-label={`${order.orderId} বিস্তারিত`}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-secondary">
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {data && data.total > 0 && (
        <nav className="flex flex-wrap items-center justify-between gap-2 text-sm" aria-label="পাতা">
          <p className="text-muted-foreground">
            {data.total}টির মধ্যে {(page - 1) * perPage + 1}–{Math.min(page * perPage, data.total)} · পাতা {page} / {totalPages}
          </p>
          <div className="flex items-center gap-1">
            <label htmlFor="per-page" className="sr-only">প্রতি পাতায়</label>
            <select id="per-page" value={perPage} onChange={(e) => setFilter({ perPage: e.target.value === '25' ? null : e.target.value })}
              className="mr-2 rounded-lg border bg-background px-2 py-1.5 text-sm">
              {PER_PAGE.map((n) => <option key={n} value={n}>প্রতি পাতায় {n}</option>)}
            </select>
            <Button size="sm" variant="outline" onClick={() => goPage(1)} disabled={page <= 1} aria-label="প্রথম পাতা"><ChevronsLeft className="h-4 w-4" aria-hidden="true" /></Button>
            <Button size="sm" variant="outline" onClick={() => goPage(page - 1)} disabled={page <= 1} aria-label="আগের পাতা"><ChevronLeft className="h-4 w-4" aria-hidden="true" /></Button>
            <Button size="sm" variant="outline" onClick={() => goPage(page + 1)} disabled={page >= totalPages} aria-label="পরের পাতা"><ChevronRight className="h-4 w-4" aria-hidden="true" /></Button>
            <Button size="sm" variant="outline" onClick={() => goPage(totalPages)} disabled={page >= totalPages} aria-label="শেষ পাতা"><ChevronsRight className="h-4 w-4" aria-hidden="true" /></Button>
          </div>
        </nav>
      )}

      {detailId && (
        <OrderDetailPanel
          orderId={detailId}
          canDelete={canManage}
          couriers={{ pathao: courierConfig.pathao.enabled, steadfast: courierConfig.steadfast.enabled, redx: courierConfig.redx.enabled }}
          onSendToCourier={handleSendToCourier}
          onDelete={handleDelete}
          onClose={() => setDetailId(null)}
          onChanged={() => setReload((n) => n + 1)}
        />
      )}
    </div>
  );
}
