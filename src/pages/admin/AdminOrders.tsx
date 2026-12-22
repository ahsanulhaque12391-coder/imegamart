import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, Banknote, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, CircleDollarSign, Download, Eye,
  LayoutGrid, List, Loader2, PackageCheck, RefreshCw, RotateCcw, Search, ShoppingBag, SlidersHorizontal, Trash2,
  TrendingUp, Truck, Wallet, X,
} from 'lucide-react';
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
import ConfirmDialog, { type ConfirmRequest } from '@/components/admin/ConfirmDialog';
import OrderCard, { RiskBadge, SameTxnWarning, fulfilmentTone, taka, type Risk } from './orders/OrderCard';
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
const PER_PAGE = [24, 48, 96];
const BULK_TARGETS: Fulfilment[] = ['confirmed', 'processing', 'ready_to_ship', 'dispatched', 'delivered', 'cancelled'];
const QUICK_RANGES = ['all', 'today', 'yesterday', 'last7', 'last30', 'this_month'];
const PAYMENT_METHODS: [string, string][] = [['cod', 'Cash on delivery'], ['bkash', 'bKash'], ['nagad', 'Nagad'], ['rocket', 'Rocket'], ['upay', 'upay']];
const field = 'rounded-lg border bg-background px-3 py-2 text-sm';

/** orderId → consignment booked whose order save failed (module-level: survives a re-render, not a reload). */
const bookedConsignments = new Map<string, { courier: string; trackingId: string }>();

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
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);
  const [exporting, setExporting] = useState(false);
  const [searchText, setSearchText] = useState(params.get('search') ?? '');
  const [risk, setRisk] = useState<Record<string, Risk>>({});
  const [trust, setTrust] = useState<Record<string, Trust | null>>({});
  const [purging, setPurging] = useState(false);
  const [stepBusy, setStepBusy] = useState<Record<string, string>>({});
  const [showFilters, setShowFilters] = useState(false);
  const [courierConfig, setCourierConfig] = useState(getCourierConfig());

  const page = Math.max(1, Number(params.get('page') || 1) || 1);
  const perPage = PER_PAGE.includes(Number(params.get('perPage'))) ? Number(params.get('perPage')) : 24;
  const activeStatus = params.get('status') || 'all';
  const range = params.get('range') || 'all';
  const view = params.get('view') === 'table' ? 'table' : 'cards';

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
      .catch((err) => { if (!cancelled) setError(getErrorMessage(err) || 'Could not load orders.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [query, reload]);

  useEffect(() => { fetchCourierConfig().then(setCourierConfig).catch(() => {}); }, []);

  // Order-history risk for the phones on this page (display only — the server cannot filter on it).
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
  // one at a time so a page of orders does not burst the courier APIs.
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

  const permissions = data?.permissions;
  const rows = data?.rows ?? [];
  const allOnPageSelected = rows.length > 0 && rows.every((r) => selected.has(r.orderId));

  const handleDeleteCancelled = () => {
    const n = data?.statusCounts?.cancelled ?? 0;
    if (purging) return;
    setConfirmReq({
      title: `Permanently delete ALL cancelled orders${n ? ` (${n})` : ''}?`,
      body: 'This cannot be undone.', confirmLabel: 'Delete all', destructive: true,
      onConfirm: () => void purgeCancelled(),
    });
  };

  const purgeCancelled = async () => {
    setPurging(true);
    try {
      const { deleted } = await deleteCancelledOrders();
      toast.success(`${deleted} cancelled order${deleted === 1 ? '' : 's'} deleted.`);
      setSelected(new Set());
      setReload((x) => x + 1);
    } catch (err) {
      toast.error(getErrorMessage(err) || 'Could not delete.');
    } finally {
      setPurging(false);
    }
  };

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
      toast.success(`CSV downloaded — ${data?.summary.orderCount ?? ''} orders in this filter.`);
    } catch (err) {
      toast.error('Export failed: ' + getErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const handleBulk = () => {
    if (selected.size === 0 || bulkBusy) return;
    if (bulkTo === 'cancelled') {
      setConfirmReq({ title: `Cancel ${selected.size} orders?`, body: 'Their products go back into stock.', confirmLabel: 'Cancel orders', destructive: true, onConfirm: () => void runBulk() });
    } else void runBulk();
  };

  const runBulk = async () => {
    setBulkBusy(true);
    try {
      const result = await bulkUpdateOrders([...selected], 'fulfilment', bulkTo, bulkReason.trim() || 'bulk action');
      setBulkResult(result);
      if (result.failed === 0) toast.success(`${result.succeeded} orders updated`);
      else toast.warning(`${result.succeeded} updated, ${result.failed} not — see why below`);
      setSelected(new Set());
      setReload((n) => n + 1);
    } catch (err) {
      toast.error('Bulk update failed: ' + getErrorMessage(err));
    } finally {
      setBulkBusy(false);
    }
  };

  /** One-tap status change from an order card. */
  const handleStep = (orderId: string, rowVersion: number, to: Fulfilment) => {
    if (to === 'cancelled') {
      setConfirmReq({ title: `Cancel order ${orderId}?`, body: 'Its products go back into stock.', confirmLabel: 'Cancelled', destructive: true, onConfirm: () => void runStep(orderId, rowVersion, to) });
      return;
    }
    void runStep(orderId, rowVersion, to);
  };

  const runStep = async (orderId: string, rowVersion: number, to: Fulfilment) => {
    setStepBusy((b) => ({ ...b, [orderId]: to }));
    try {
      await updateOrderState({ orderId, dimension: 'fulfilment', to, rowVersion, reason: 'quick action' });
      toast.success(`${orderId} → ${FULFILMENT_LABELS[to]}`);
      setReload((n) => n + 1);
    } catch (err) {
      toast.error(`${orderId}: ${getErrorMessage(err)}`);
    } finally {
      setStepBusy((b) => { const next = { ...b }; delete next[orderId]; return next; });
    }
  };

  const handleSendToCourier = async (order: OrderDetail, courier: 'pathao' | 'steadfast' | 'redx') => {
    // A booking that succeeded but whose order save failed is remembered here,
    // so a retry saves the existing tracking number instead of booking again.
    const booked = bookedConsignments.get(order.orderId);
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
    let trackingId: string;
    try {
      if (booked && booked.courier === courier) {
        trackingId = booked.trackingId;
      } else {
        const result = await sendToCourierApi(courier, order.orderId, orderData);
        const id = result?.consignment_id || result?.tracking_code || result?.tracking_id;
        // Never invent a tracking number: without one the booking is not confirmed.
        if (!id) throw new Error('The courier returned no tracking number — check the courier panel.');
        trackingId = String(id);
        bookedConsignments.set(order.orderId, { courier, trackingId });
      }
    } catch (err) {
      toast.error(`Courier: ${getErrorMessage(err)}`);
      return;
    }
    try {
      await updateOrder(order.orderId, { trackingNumber: trackingId, courierName: label });
      bookedConsignments.delete(order.orderId);
      if (order.nextFulfilment.includes('dispatched')) {
        await updateOrderState({ orderId: order.orderId, dimension: 'fulfilment', to: 'dispatched', reason: `${label}: ${trackingId}` });
      } else {
        toast.info('Courier booked. Set the order to "Ready to ship", then "With courier".');
      }
      toast.success(`${label} — ${order.orderId} — tracking: ${trackingId}`);
      setReload((n) => n + 1);
    } catch (err) {
      // The consignment EXISTS. Say so with its number; the retry button will only save it.
      toast.error(`${label} booked (tracking ${trackingId}) but the order could not be saved: ${getErrorMessage(err)}. Press the courier button again to save it.`, { duration: 12000 });
    }
  };

  const handleDelete = async (orderId: string): Promise<boolean> => {
    setConfirmReq({
      title: `Delete order ${orderId}?`, body: 'Products that have not been sent out go back into stock.',
      confirmLabel: 'Delete order', destructive: true,
      onConfirm: async () => {
        try {
          await deleteOrder(orderId);
          toast.success(`Order ${orderId} deleted`);
          setDetailId(null);
          setReload((n) => n + 1);
        } catch (err) {
          toast.error('Could not delete: ' + getErrorMessage(err));
        }
      },
    });
    return false;
  };

  const sortValue = `${params.get('sort') || 'created_at'}:${params.get('dir') || 'desc'}`;
  const basis = params.get('dateBasis') || 'placed';
  const basisKey = (basis === 'closed' ? 'placed' : basis) as keyof NonNullable<typeof rows[number]['dhaka']>;
  const totalPages = Math.max(1, data?.totalPages ?? 1);
  const goPage = (n: number) => setFilter({ page: String(Math.min(Math.max(1, n), totalPages)) }, true);

  // Every filter that narrows the list, as a removable chip.
  const chips: { key: string; label: string; clear: Record<string, null> }[] = [];
  if (params.get('search')) chips.push({ key: 'search', label: `Search: ${params.get('search')}`, clear: { search: null } });
  if (range !== 'all') {
    const r = RANGE_PRESETS.find((x) => x.value === range)?.label ?? range;
    const dates = range === 'custom' ? ` ${params.get('from') ?? '…'} → ${params.get('to') ?? '…'}` : '';
    chips.push({ key: 'range', label: `${r}${dates}`, clear: { range: null, from: null, to: null } });
  }
  if (basis !== 'placed') chips.push({ key: 'basis', label: `By ${DATE_BASES.find((b) => b.value === basis)?.label}`, clear: { dateBasis: null } });
  if (params.get('paymentStatus')) chips.push({ key: 'ps', label: PAYMENT_STATUS_LABELS[params.get('paymentStatus')!] ?? params.get('paymentStatus')!, clear: { paymentStatus: null } });
  if (params.get('paymentMethod')) chips.push({ key: 'pm', label: PAYMENT_METHODS.find(([v]) => v === params.get('paymentMethod'))?.[1] ?? params.get('paymentMethod')!, clear: { paymentMethod: null } });
  if (params.get('settlement')) chips.push({ key: 'st', label: `COD: ${SETTLEMENT_LABELS[params.get('settlement')!] ?? params.get('settlement')}`, clear: { settlement: null } });
  const clearAll = () => {
    setSearchText('');
    setFilter({ search: null, range: null, from: null, to: null, dateBasis: null, paymentStatus: null, paymentMethod: null, settlement: null, status: null });
  };
  const advancedCount = chips.filter((c) => c.key !== 'search' && c.key !== 'range').length;

  const s = data?.summary;
  const moneyCards = s ? [
    { label: 'Orders', value: String(s.orderCount), icon: ShoppingBag, tone: 'text-blue-600 bg-blue-50' },
    { label: 'Order value', value: taka(s.placedValue), icon: CircleDollarSign, tone: 'text-violet-600 bg-violet-50' },
    { label: 'Average order', value: taka(s.orderCount ? s.placedValue / s.orderCount : 0), icon: TrendingUp, tone: 'text-sky-600 bg-sky-50' },
    { label: 'Money received', value: taka(s.paidValue), icon: Wallet, tone: 'text-emerald-600 bg-emerald-50', hint: 'Paid orders' },
    { label: 'COD still to collect', value: taka(s.pendingCod), icon: Truck, tone: 'text-amber-600 bg-amber-50', hint: 'Confirmed orders, not income yet' },
    { label: 'COD received by shop', value: taka(s.settledToMerchant), icon: Banknote, tone: 'text-teal-600 bg-teal-50' },
    { label: 'Refunded', value: taka(s.refundedValue), icon: RotateCcw, tone: 'text-rose-600 bg-rose-50' },
    { label: 'Delivered', value: String(data?.statusCounts?.delivered ?? 0), icon: PackageCheck, tone: 'text-green-600 bg-green-50', hint: 'Orders in this period' },
  ] : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-heading font-bold">Orders</h2>
          {data && <p className="text-xs text-muted-foreground">{data.range.label} · {data.summary.orderCount} orders · times in Asia/Dhaka</p>}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <div className="inline-flex rounded-lg border p-0.5" role="group" aria-label="View">
            <button type="button" aria-pressed={view === 'cards'} onClick={() => setFilter({ view: null }, true)}
              className={`inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium ${view === 'cards' ? 'bg-primary text-primary-foreground' : 'hover:bg-secondary'}`}>
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" /> Cards
            </button>
            <button type="button" aria-pressed={view === 'table'} onClick={() => setFilter({ view: 'table' }, true)}
              className={`inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium ${view === 'table' ? 'bg-primary text-primary-foreground' : 'hover:bg-secondary'}`}>
              <List className="h-3.5 w-3.5" aria-hidden="true" /> Table
            </button>
          </div>
          {permissions?.export && (
            <Button size="sm" variant="outline" onClick={handleExport} disabled={exporting || !data || data.summary.orderCount === 0}
              title="Every order in this filter (all pages), up to 20,000">
              {exporting ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="mr-1 h-4 w-4" aria-hidden="true" />}
              Export CSV
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => setReload((n) => n + 1)} disabled={loading}>
            <RefreshCw className={`mr-1 h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> Refresh
          </Button>
        </div>
      </div>

      {/* Money for the whole filtered result, one card each */}
      {s && (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
          {moneyCards.map(({ label, value, icon: Icon, tone, hint }) => (
            <div key={label} className="rounded-xl border bg-card p-3 shadow-sm">
              <div className={`mb-2 inline-flex h-8 w-8 items-center justify-center rounded-lg ${tone}`}><Icon className="h-4 w-4" aria-hidden="true" /></div>
              <dt className="text-[11px] text-muted-foreground">{label}</dt>
              <dd className="text-base font-bold tabular-nums leading-tight">{value}</dd>
              {hint && <p className="text-[10px] text-muted-foreground">{hint}</p>}
            </div>
          ))}
        </dl>
      )}

      {data?.profit?.available && (
        <div className="rounded-xl border bg-card p-3 shadow-sm">
          <dl className="grid grid-cols-3 gap-2">
            {[
              ['Goods sold (after discount)', taka(data.profit.goodsRevenue)],
              ['Goods cost', taka(data.profit.goodsCost)],
              ['Gross profit', taka(data.profit.grossProfit)],
            ].map(([label, value], i) => (
              <div key={label}>
                <dt className="text-[11px] text-muted-foreground">{label}</dt>
                <dd className={`text-sm font-bold tabular-nums ${i === 2 ? (data.profit!.grossProfit >= 0 ? 'text-success' : 'text-destructive') : ''}`}>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-[11px] leading-snug text-muted-foreground">
            Covers {data.profit.ordersCosted} orders. Delivery charges are left out (the site does not know what the courier charges). Only confirmed orders count: not new, cancelled or returned ones.
          </p>
          {data.profit.ordersMissingCost > 0 && (
            <p className="mt-1.5 flex items-start gap-1.5 text-[11px] font-medium leading-snug text-warning">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {data.profit.ordersMissingCost} orders are left out because a product in them has no cost price. Add cost prices under Products to include them.
            </p>
          )}
        </div>
      )}

      {/* Filters */}
      <div className="space-y-2 rounded-xl border bg-card p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <label htmlFor="order-search" className="sr-only">Search orders</label>
            <input id="order-search" value={searchText} onChange={(e) => setSearchText(e.target.value)}
              placeholder="Order ID, name, phone or email…"
              className="w-full rounded-lg border py-2 pl-9 pr-8 text-sm focus:outline-none focus:ring-1 focus:ring-primary" />
            {searchText && (
              <button type="button" onClick={() => setSearchText('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
          <select aria-label="Sort" value={sortValue} onChange={(e) => { const [sort, dir] = e.target.value.split(':'); setFilter({ sort: sort === 'created_at' ? null : sort, dir: dir === 'desc' ? null : dir }); }} className={field}>
            {SORTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <Button size="sm" variant={showFilters ? 'default' : 'outline'} onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters}>
            <SlidersHorizontal className="mr-1 h-4 w-4" aria-hidden="true" /> Filters{advancedCount ? ` (${advancedCount})` : ''}
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Date range">
          {QUICK_RANGES.map((value) => (
            <button key={value} type="button" aria-pressed={range === value}
              onClick={() => setFilter({ range: value === 'all' ? null : value, from: null, to: null })}
              className={`h-8 rounded-full border px-3 text-xs font-medium transition-colors ${range === value ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-secondary'}`}>
              {RANGE_PRESETS.find((r) => r.value === value)?.label}
            </button>
          ))}
          <button type="button" aria-pressed={range === 'custom'} onClick={() => { setFilter({ range: 'custom' }); setShowFilters(true); }}
            className={`h-8 rounded-full border px-3 text-xs font-medium transition-colors ${range === 'custom' ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-secondary'}`}>
            Custom dates
          </button>
        </div>

        {showFilters && (
          <div className="grid gap-2 border-t pt-3 sm:grid-cols-2 lg:grid-cols-4">
            {range === 'custom' && (
              <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                <label className="text-xs text-muted-foreground" htmlFor="order-from">From</label>
                <input id="order-from" type="date" value={params.get('from') ?? ''} onChange={(e) => setFilter({ from: e.target.value || null })} className={field} />
                <label className="text-xs text-muted-foreground" htmlFor="order-to">To (inclusive)</label>
                <input id="order-to" type="date" value={params.get('to') ?? ''} onChange={(e) => setFilter({ to: e.target.value || null })} className={field} />
              </div>
            )}
            <select aria-label="Date basis" value={basis} onChange={(e) => setFilter({ dateBasis: e.target.value === 'placed' ? null : e.target.value })} className={field}>
              {DATE_BASES.map((b) => <option key={b.value} value={b.value}>Dates by: {b.label}</option>)}
            </select>
            <select aria-label="Payment status" value={params.get('paymentStatus') ?? ''} onChange={(e) => setFilter({ paymentStatus: e.target.value || null })} className={field}>
              <option value="">Any payment status</option>
              {Object.entries(PAYMENT_STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <select aria-label="Payment method" value={params.get('paymentMethod') ?? ''} onChange={(e) => setFilter({ paymentMethod: e.target.value || null })} className={field}>
              <option value="">Any payment method</option>
              {PAYMENT_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <select aria-label="COD settlement" value={params.get('settlement') ?? ''} onChange={(e) => setFilter({ settlement: e.target.value || null })} className={field}>
              <option value="">Any COD settlement</option>
              {Object.entries(SETTLEMENT_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
        )}

        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {chips.map((c) => (
              <span key={c.key} className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs">
                {c.label}
                <button type="button" aria-label={`Remove ${c.label}`} onClick={() => { if (c.key === 'search') setSearchText(''); setFilter(c.clear); }} className="rounded-full hover:text-destructive">
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </span>
            ))}
            <button type="button" onClick={clearAll} className="text-xs font-medium text-primary hover:underline">Clear all</button>
          </div>
        )}
      </div>

      {/* Status tabs — counts ignore only the status filter */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-hide" role="group" aria-label="By status">
        {STATUS_TABS.map((tab) => (
          <button key={tab.value} type="button" aria-pressed={activeStatus === tab.value}
            onClick={() => setFilter({ status: tab.value === 'all' ? null : tab.value })}
            className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${activeStatus === tab.value ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-secondary'}`}>
            {tab.label}
            <span className={`rounded-full px-1.5 text-[10px] tabular-nums ${activeStatus === tab.value ? 'bg-white/20' : 'bg-secondary'}`}>{data?.statusCounts?.[tab.value] ?? 0}</span>
          </button>
        ))}
      </div>

      {activeStatus === 'cancelled' && permissions?.delete && rows.length > 0 && (
        <div className="flex justify-end">
          <Button size="sm" variant="destructive" onClick={handleDeleteCancelled} disabled={purging}>
            {purging ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />}
            Delete all cancelled orders
          </Button>
        </div>
      )}

      {/* Bulk actions */}
      {permissions?.bulk && rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="inline-flex items-center gap-1.5">
            <input type="checkbox" checked={allOnPageSelected} onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((r) => r.orderId)) : new Set())} />
            Select all on this page
          </label>
        </div>
      )}
      {permissions?.bulk && selected.size > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-background/95 px-3 py-2 shadow-md backdrop-blur">
          <span className="text-sm font-medium">{selected.size} selected</span>
          <label htmlFor="bulk-to" className="text-sm">Set to:</label>
          <select id="bulk-to" value={bulkTo} onChange={(e) => setBulkTo(e.target.value as Fulfilment)} className="rounded-lg border bg-background px-2 py-1.5 text-sm">
            {BULK_TARGETS.filter((to) => to !== 'dispatched' || permissions.dispatch).map((to) => <option key={to} value={to}>{FULFILMENT_LABELS[to]}</option>)}
          </select>
          <label htmlFor="bulk-reason" className="sr-only">Reason</label>
          <input id="bulk-reason" value={bulkReason} onChange={(e) => setBulkReason(e.target.value)} placeholder="Reason (optional)" maxLength={200}
            className="min-w-0 flex-1 rounded-lg border bg-background px-2 py-1.5 text-sm" />
          <Button size="sm" onClick={handleBulk} disabled={bulkBusy}>
            {bulkBusy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" />} Apply
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
          <p className="basis-full text-[11px] text-muted-foreground">Only changes allowed from each order's current status are applied; the rest are listed with the reason.</p>
        </div>
      )}
      {bulkResult && bulkResult.failed > 0 && (
        <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
          <p className="font-medium">{bulkResult.succeeded} updated, {bulkResult.failed} not:</p>
          <ul className="mt-1 list-disc pl-5">
            {bulkResult.results.filter((r) => !r.ok).map((r) => <li key={r.orderId}><span className="font-mono">{r.orderId}</span> — {r.error}</li>)}
          </ul>
          <Button size="sm" variant="ghost" className="mt-1" onClick={() => setBulkResult(null)}>OK</Button>
        </div>
      )}

      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          {error} <Button size="sm" variant="outline" className="ml-2" onClick={() => setReload((n) => n + 1)}>Try again</Button>
        </div>
      ) : !data && loading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => <div key={i} className="h-56 animate-pulse rounded-xl border bg-secondary/40" />)}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border bg-secondary/20 py-12 text-center">
          <p className="text-sm text-muted-foreground">No orders match these filters.</p>
          {chips.length > 0 && <Button size="sm" variant="outline" className="mt-3" onClick={clearAll}>Clear filters</Button>}
        </div>
      ) : view === 'cards' ? (
        <div className={`grid gap-3 sm:grid-cols-2 xl:grid-cols-3 transition-opacity ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
          {rows.map((order) => (
            <OrderCard
              key={order.orderId}
              order={order}
              date={order.dhaka?.[basisKey]}
              trust={trust[order.customerPhone]}
              risk={risk[order.customerPhone]}
              selectable={Boolean(permissions?.bulk)}
              selected={selected.has(order.orderId)}
              busyStep={stepBusy[order.orderId]}
              onSelect={(checked) => setSelected((prev) => { const next = new Set(prev); if (checked) next.add(order.orderId); else next.delete(order.orderId); return next; })}
              onStep={(to) => handleStep(order.orderId, order.rowVersion, to)}
              onOpen={() => setDetailId(order.orderId)}
            />
          ))}
        </div>
      ) : (
        <div className={`overflow-x-auto rounded-xl border bg-background ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-secondary/30 text-left text-xs text-muted-foreground">
                {permissions?.bulk && (
                  <th className="w-10 px-3 py-2.5">
                    <input type="checkbox" aria-label="Select every order on this page" checked={allOnPageSelected}
                      onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((r) => r.orderId)) : new Set())} />
                  </th>
                )}
                <th className="px-3 py-2.5 font-medium">Order</th>
                <th className="px-3 py-2.5 font-medium">Customer</th>
                <th className="px-3 py-2.5 font-medium">Total</th>
                <th className="px-3 py-2.5 font-medium">Payment</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium">COD settlement</th>
                <th className="px-3 py-2.5 font-medium">{DATE_BASES.find((b) => b.value === basis)?.label}</th>
                <th className="px-3 py-2.5 font-medium">Risk</th>
                <th className="px-3 py-2.5 font-medium"><span className="sr-only">Details</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((order) => (
                <tr key={order.orderId} className={`border-b last:border-0 hover:bg-secondary/20 ${selected.has(order.orderId) ? 'bg-primary/5' : ''}`}>
                  {permissions?.bulk && (
                    <td className="px-3 py-2.5">
                      <input type="checkbox" aria-label={`Select ${order.orderId}`} checked={selected.has(order.orderId)}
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
                    <SameTxnWarning orders={order.sameTxn} />
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${fulfilmentTone[order.fulfilment]}`}>{FULFILMENT_LABELS[order.fulfilment]}</span>
                    {order.tracking && <span className="mt-0.5 block text-[11px] text-muted-foreground">{order.courier}: {order.tracking}</span>}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-muted-foreground">{order.payment === 'cod' ? SETTLEMENT_LABELS[order.settlement] ?? order.settlement : '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-xs tabular-nums text-muted-foreground">{order.dhaka?.[basisKey] || '—'}</td>
                  <td className="px-3 py-2.5">{risk[order.customerPhone] ? <RiskBadge risk={risk[order.customerPhone]} /> : <span className="text-muted-foreground">—</span>}</td>
                  <td className="px-3 py-2.5">
                    <button type="button" onClick={() => setDetailId(order.orderId)} aria-label={`Details for ${order.orderId}`}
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
        <nav className="flex flex-wrap items-center justify-between gap-2 text-sm" aria-label="Pages">
          <p className="text-muted-foreground">
            {(page - 1) * perPage + 1}–{Math.min(page * perPage, data.total)} of {data.total} · page {page} / {totalPages}
          </p>
          <div className="flex items-center gap-1">
            <label htmlFor="per-page" className="sr-only">Per page</label>
            <select id="per-page" value={perPage} onChange={(e) => setFilter({ perPage: e.target.value === '24' ? null : e.target.value })}
              className="mr-2 rounded-lg border bg-background px-2 py-1.5 text-sm">
              {PER_PAGE.map((n) => <option key={n} value={n}>{n} per page</option>)}
            </select>
            <Button size="sm" variant="outline" onClick={() => goPage(1)} disabled={page <= 1} aria-label="First page"><ChevronsLeft className="h-4 w-4" aria-hidden="true" /></Button>
            <Button size="sm" variant="outline" onClick={() => goPage(page - 1)} disabled={page <= 1} aria-label="Previous page"><ChevronLeft className="h-4 w-4" aria-hidden="true" /></Button>
            <Button size="sm" variant="outline" onClick={() => goPage(page + 1)} disabled={page >= totalPages} aria-label="Next page"><ChevronRight className="h-4 w-4" aria-hidden="true" /></Button>
            <Button size="sm" variant="outline" onClick={() => goPage(totalPages)} disabled={page >= totalPages} aria-label="Last page"><ChevronsRight className="h-4 w-4" aria-hidden="true" /></Button>
          </div>
        </nav>
      )}

      {detailId && (
        <OrderDetailPanel
          orderId={detailId}
          canDelete={hasAdminRole('admin')}
          couriers={{ pathao: courierConfig.pathao.enabled, steadfast: courierConfig.steadfast.enabled, redx: courierConfig.redx.enabled }}
          onSendToCourier={handleSendToCourier}
          onDelete={handleDelete}
          onClose={() => setDetailId(null)}
          onChanged={() => setReload((n) => n + 1)}
        />
      )}
      <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
