import { useState, useEffect, useCallback, useRef } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { Search, Eye, X, Truck, Loader2, CheckCircle, RefreshCw, Sheet, ShieldCheck, ShieldAlert, AlertTriangle, Send, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getCourierConfig, fetchCourierConfig } from '@/lib/courierConfig';
import { hasAdminRole } from '@/lib/adminAuth';
import { toast } from 'sonner';
import { getOrders, updateOrder, deleteOrder, type ApiOrder } from '@/services/api';
import { getSiteSettings } from '@/lib/siteSettings';
import { authFetch } from '@/lib/apiFetch';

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

interface FraudData {
  riskLevel: 'safe' | 'medium' | 'high';
  riskScore: number;
  codBlocked: boolean;
  courierData: Array<{
    source: string;
    available: boolean;
    totalDelivered?: number;
    totalReturned?: number;
    totalCancelled?: number;
    totalParcels?: number;
    deliveryRate?: number;
    returnRate?: number;
    flagged?: boolean;
    error?: string;
  }>;
}

const statusColors: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-800',
  confirmed: 'bg-blue-100 text-blue-800',
  processing: 'bg-purple-100 text-purple-800',
  shipped: 'bg-indigo-100 text-indigo-800',
  delivered: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-red-100 text-red-800',
  returned: 'bg-gray-100 text-gray-800',
};

const statusLabels: Record<string, string> = {
  pending: 'Pending', confirmed: 'Confirmed', processing: 'Processing',
  shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled', returned: 'Returned',
};

const allStatuses = ['all', 'pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];

export default function AdminOrders() {
  const canManageOrders = hasAdminRole('admin', 'moderator');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [fraudFilter, setFraudFilter] = useState<'all' | 'safe' | 'medium' | 'high'>('all');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [selectedOrder, setSelectedOrder] = useState<ApiOrder | null>(null);
  const [orders, setOrders] = useState<ApiOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [sendingCourier, setSendingCourier] = useState(false);
  const [courierChoice, setCourierChoice] = useState<'pathao' | 'steadfast' | 'redx' | null>(null);
  const [syncingSheets, setSyncingSheets] = useState(false);
  const [fraudData, setFraudData] = useState<FraudData | null>(null);
  const [fraudLoading, setFraudLoading] = useState(false);
  const [fraudCache, setFraudCache] = useState<Record<string, FraudData>>({});
  const [quickCourierOrder, setQuickCourierOrder] = useState<string | null>(null);
  const [sendingQuickCourier, setSendingQuickCourier] = useState<string | null>(null);
  const [courierConfigState, setCourierConfigState] = useState(getCourierConfig());
  const quickCourierRef = useRef<HTMLDivElement>(null);

  const fetchFraudData = useCallback(async (phone: string) => {
    if (!phone || !/^01[3-9]\d{8}$/.test(phone)) { setFraudData(null); return; }
    setFraudLoading(true);
    try {
      const res = await fetch('/api/fraud-check.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone }),
      });
      if (res.ok) {
        const json = await res.json();
        setFraudData(json);
      } else {
        setFraudData(null);
      }
    } catch {
      setFraudData(null);
    }
    setFraudLoading(false);
  }, []);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getOrders();
      setOrders(data);
      // Batch fraud check for unique phones
      const phones = [...new Set(data.map(o => o.customer_phone).filter(p => /^01[3-9]\d{8}$/.test(p)))];
      phones.forEach(async (phone) => {
        try {
          const res = await fetch('/api/fraud-check.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone }),
          });
          if (res.ok) {
            const json = await res.json();
            setFraudCache(prev => {
              if (prev[phone]) return prev;
              return { ...prev, [phone]: json };
            });
          }
        } catch (e) { if (import.meta.env.DEV) console.error('[Orders] Fraud check failed for phone:', e); }
      });
    } catch (err) {
      toast.error('Orders load failed: ' + getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadOrders(); }, [loadOrders]);

  // Fetch courier config from backend API
  useEffect(() => {
    fetchCourierConfig().then(setCourierConfigState).catch(() => {});
  }, []);

  const filtered = orders.filter(o => {
    const matchSearch = !search || 
      o.order_id.toLowerCase().includes(search.toLowerCase()) ||
      o.customer_name.toLowerCase().includes(search.toLowerCase()) ||
      o.customer_phone.includes(search);
    const matchStatus = statusFilter === 'all' || o.status === statusFilter;
    const matchFraud = fraudFilter === 'all' || (fraudCache[o.customer_phone]?.riskLevel === fraudFilter);
    return matchSearch && matchStatus && matchFraud;
  }).sort((a, b) => {
    const da = new Date(a.created_at).getTime();
    const db = new Date(b.created_at).getTime();
    return sortOrder === 'newest' ? db - da : da - db;
  });

  const hasPathao = courierConfigState.pathao.enabled;
  const hasSteadfast = courierConfigState.steadfast.enabled;
  const hasRedx = courierConfigState.redx.enabled;
  const hasCourier = hasPathao || hasSteadfast || hasRedx;

  const canSendToCourier = (order: ApiOrder) => {
    return !['cancelled', 'delivered', 'returned', 'shipped'].includes(order.status);
  };

  const handleStatusChange = async (orderId: string, status: string) => {
    try {
      await updateOrder(orderId, { status });
      setOrders(prev => prev.map(o => o.order_id === orderId ? { ...o, status } : o));
      if (selectedOrder?.order_id === orderId) {
        setSelectedOrder(prev => prev ? { ...prev, status } : null);
      }
      toast.success(`Status updated to ${statusLabels[status]}`);
    } catch (err) {
      toast.error('Update failed: ' + getErrorMessage(err));
    }
  };

  const handleDeleteOrder = async (orderId: string) => {
    if (!confirm(`অর্ডার ${orderId} মুছে ফেলতে চান? স্টক ফেরত আসবে।`)) return;
    try {
      await deleteOrder(orderId);
      setOrders(prev => prev.filter(o => o.order_id !== orderId));
      if (selectedOrder?.order_id === orderId) setSelectedOrder(null);
      toast.success(`অর্ডার ${orderId} মুছে ফেলা হয়েছে`);
    } catch (err) {
      toast.error('মুছতে সমস্যা: ' + getErrorMessage(err));
    }
  };

  const handleSendToCourier = async (order: ApiOrder, courier: 'pathao' | 'steadfast' | 'redx') => {
    setSendingCourier(true);
    try {
      const codAmount = order.payment === 'cod' ? order.total : 0;
      const fullAddress = `${order.address}, ${order.district}`;
      const orderData: Record<string, unknown> = {
        recipient_name: order.customer_name,
        recipient_phone: order.customer_phone,
        recipient_address: fullAddress,
        cod_amount: codAmount,
        amount_to_collect: codAmount,
        invoice: order.order_id,
        merchant_order_id: order.order_id,
        note: `Order ${order.order_id}`,
        special_instruction: `Order ${order.order_id}`,
        district: order.district,
        // Pathao required defaults
        delivery_type: 48,
        item_type: 2,
        item_quantity: 1,
        item_weight: 0.5,
        item_description: `Order ${order.order_id}`,
      };
      const result = await sendToCourierApi(courier, order.order_id, orderData);
      const trackingId = result?.consignment_id || result?.tracking_code || result?.tracking_id || `${courier.toUpperCase().slice(0,3)}${Date.now().toString().slice(-8)}`;
      await updateOrder(order.order_id, { status: 'shipped', trackingNumber: trackingId, courierName: courier.charAt(0).toUpperCase() + courier.slice(1) });
      toast.success(`✅ ${courier} parcel created! Tracking: ${trackingId}`);
      loadOrders();
    } catch (err) {
      toast.error(`Courier error: ${getErrorMessage(err)}`);
    } finally {
      setSendingCourier(false);
      setCourierChoice(null);
    }
  };

  const handleQuickSendToCourier = async (order: ApiOrder, courier: 'pathao' | 'steadfast' | 'redx') => {
    setSendingQuickCourier(order.order_id);
    try {
      const codAmount = order.payment === 'cod' ? order.total : 0;
      const fullAddress = `${order.address}, ${order.district}`;
      const orderData: Record<string, unknown> = {
        recipient_name: order.customer_name,
        recipient_phone: order.customer_phone,
        recipient_address: fullAddress,
        cod_amount: codAmount,
        amount_to_collect: codAmount,
        invoice: order.order_id,
        merchant_order_id: order.order_id,
        note: `Order ${order.order_id}`,
        special_instruction: `Order ${order.order_id}`,
        district: order.district,
        delivery_type: 48,
        item_type: 2,
        item_quantity: 1,
        item_weight: 0.5,
        item_description: `Order ${order.order_id}`,
      };
      const result = await sendToCourierApi(courier, order.order_id, orderData);
      const trackingId = result?.consignment_id || result?.tracking_code || result?.tracking_id || `${courier.toUpperCase().slice(0,3)}${Date.now().toString().slice(-8)}`;
      await updateOrder(order.order_id, { status: 'shipped', trackingNumber: trackingId, courierName: courier.charAt(0).toUpperCase() + courier.slice(1) });
      toast.success(`✅ ${courier.charAt(0).toUpperCase() + courier.slice(1)} — ${order.order_id} — Tracking: ${trackingId}`);
      setQuickCourierOrder(null);
      loadOrders();
    } catch (err) {
      toast.error(`Courier error: ${getErrorMessage(err)}`);
    } finally {
      setSendingQuickCourier(null);
    }
  };

  // Close quick courier dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (quickCourierRef.current && !quickCourierRef.current.contains(e.target as Node)) {
        setQuickCourierOrder(null);
      }
    };
    if (quickCourierOrder) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [quickCourierOrder]);

  const sheetWebhook = getSiteSettings().googleSheetWebhookUrl?.trim();

  const handleSyncToSheets = async () => {
    if (!sheetWebhook) { toast.error('আগে Settings → Google Sheets এ Webhook URL সেট করুন।'); return; }
    setSyncingSheets(true);
    try {
      const payload = orders.map(o => ({
        order_id: o.order_id, customer_name: o.customer_name, customer_phone: o.customer_phone,
        district: o.district, address: o.address,
        products: o.items?.map(i => `${i.product_name} (x${i.quantity})`).join(', ') || '',
        subtotal: o.subtotal, delivery: o.delivery, discount: o.discount || 0, total: o.total,
        payment: o.payment, payment_phone: o.payment_phone || '', payment_txn_id: o.payment_txn_id || '',
        status: o.status, courier_name: o.courier_name || '', tracking_number: o.tracking_number || '',
        date: o.created_at,
      }));
      await fetch(sheetWebhook, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orders: payload }) });
      toast.success(`${orders.length}টি অর্ডার Google Sheets এ sync হয়েছে!`);
    } catch (err) { toast.error('Sync ব্যর্থ: ' + getErrorMessage(err)); }
    setSyncingSheets(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-heading font-bold">Orders ({orders.length})</h2>
        <div className="flex gap-2">
          {sheetWebhook && (
            <Button size="sm" variant="outline" onClick={handleSyncToSheets} disabled={syncingSheets || orders.length === 0}>
              {syncingSheets ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Sheet className="w-4 h-4 mr-1" />}
              {syncingSheets ? 'Syncing...' : 'Sheets Sync'}
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={loadOrders} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-1 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        </div>
      </div>

      {loading && orders.length === 0 ? (
        <div className="text-center py-12"><Loader2 className="w-6 h-6 animate-spin mx-auto text-muted-foreground" /></div>
      ) : orders.length === 0 ? (
        <div className="text-center py-12 border rounded-lg bg-secondary/20">
          <p className="text-muted-foreground text-sm">কোনো অর্ডার পাওয়া যায়নি।</p>
          <p className="text-xs text-muted-foreground mt-1">কাস্টমার অর্ডার করলে এখানে দেখা যাবে।</p>
        </div>
      ) : (
        <>
          <div className="flex gap-1 overflow-x-auto scrollbar-hide">
            {allStatuses.map(s => (
              <button key={s} onClick={() => setStatusFilter(s)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md shrink-0 transition-colors ${statusFilter === s ? 'bg-primary text-primary-foreground' : 'bg-secondary hover:bg-secondary/80'}`}>
                {s === 'all' ? 'All' : statusLabels[s]} {s !== 'all' && `(${orders.filter(o => o.status === s).length})`}
              </button>
            ))}
            <span className="w-px bg-border mx-1 shrink-0" />
            {(['all', 'high', 'medium', 'safe'] as const).map(f => (
              <button key={f} onClick={() => setFraudFilter(f)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md shrink-0 transition-colors ${fraudFilter === f ? 'bg-primary text-primary-foreground' : 'bg-secondary hover:bg-secondary/80'}`}>
                {f === 'all' ? '🛡️ All' : f === 'high' ? '🔴 High Risk' : f === 'medium' ? '🟡 Medium' : '🟢 Safe'}
              </button>
            ))}
          </div>

          <div className="flex gap-3 flex-wrap">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <label htmlFor="order-search" className="sr-only">Search orders</label>
              <input id="order-search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by order #, name, phone..."
                className="w-full pl-9 pr-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
            <select value={sortOrder} onChange={e => setSortOrder(e.target.value as 'newest' | 'oldest')}
              aria-label="Sort order"
              className="px-3 py-2 text-sm border rounded-lg bg-background shrink-0">
              <option value="newest">নতুন আগে</option>
              <option value="oldest">পুরাতন আগে</option>
            </select>
          </div>

          <div className="bg-background border rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-secondary/30">
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Order #</th>
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Customer</th>
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Phone</th>
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Product</th>
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Total</th>
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Payment</th>
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Fraud</th>
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Status</th>
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Date</th>
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(order => (
                  <tr key={order.order_id} className="border-b last:border-0 hover:bg-secondary/20">
                    <td className="px-4 py-2.5 font-mono font-medium">{order.order_id}</td>
                    <td className="px-4 py-2.5">{order.customer_name}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{order.customer_phone}</td>
                    <td className="px-4 py-2.5 text-muted-foreground max-w-[200px] truncate">{order.items?.map(i => i.product_name).join(', ') || '—'}</td>
                    <td className="px-4 py-2.5 font-medium">৳{Number(order.total).toLocaleString()}</td>
                    <td className="px-4 py-2.5"><span className="text-xs uppercase font-medium">{order.payment}</span></td>
                    <td className="px-4 py-2.5">
                      {fraudCache[order.customer_phone] ? (
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          fraudCache[order.customer_phone].riskLevel === 'high' ? 'bg-destructive/10 text-destructive' :
                          fraudCache[order.customer_phone].riskLevel === 'medium' ? 'bg-yellow-100 text-yellow-800' :
                          'bg-emerald-100 text-emerald-800'
                        }`}>
                          {fraudCache[order.customer_phone].riskLevel === 'high' ? '🔴 High' :
                           fraudCache[order.customer_phone].riskLevel === 'medium' ? '🟡 Medium' : '🟢 Safe'}
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${statusColors[order.status] || 'bg-gray-100 text-gray-800'}`}>
                        {statusLabels[order.status] || order.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground text-xs">{new Date(order.created_at).toLocaleDateString('bn-BD')}</td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1 relative">
                        <button onClick={() => { setSelectedOrder(order); setFraudData(null); fetchFraudData(order.customer_phone); }} className="p-1.5 rounded hover:bg-secondary" title="View"><Eye className="w-3.5 h-3.5" /></button>
                        {canManageOrders && canSendToCourier(order) && hasCourier && (
                          <>
                            <button 
                              onClick={() => setQuickCourierOrder(quickCourierOrder === order.order_id ? null : order.order_id)}
                              className={`p-1.5 rounded transition-colors ${quickCourierOrder === order.order_id ? 'bg-primary text-primary-foreground' : 'hover:bg-primary/10 text-primary'}`} 
                              title="Send to Courier"
                              disabled={sendingQuickCourier === order.order_id}
                            >
                              {sendingQuickCourier === order.order_id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                            </button>
                            {quickCourierOrder === order.order_id && (
                              <div ref={quickCourierRef} className="absolute right-0 top-full mt-1 z-20 bg-background border rounded-lg shadow-lg p-2 min-w-[160px] space-y-1">
                                <p className="text-[10px] text-muted-foreground font-medium uppercase px-2 pb-1">কুরিয়ার বাছাই করুন</p>
                                {hasPathao && (
                                  <button onClick={() => handleQuickSendToCourier(order, 'pathao')} disabled={!!sendingQuickCourier}
                                    className="w-full text-left px-3 py-2 text-sm rounded-md hover:bg-secondary transition-colors flex items-center gap-2">
                                    🚚 Pathao
                                  </button>
                                )}
                                {hasSteadfast && (
                                  <button onClick={() => handleQuickSendToCourier(order, 'steadfast')} disabled={!!sendingQuickCourier}
                                    className="w-full text-left px-3 py-2 text-sm rounded-md hover:bg-secondary transition-colors flex items-center gap-2">
                                    📦 Steadfast
                                  </button>
                                )}
                                {hasRedx && (
                                  <button onClick={() => handleQuickSendToCourier(order, 'redx')} disabled={!!sendingQuickCourier}
                                    className="w-full text-left px-3 py-2 text-sm rounded-md hover:bg-secondary transition-colors flex items-center gap-2">
                                    🔴 RedX
                                  </button>
                                )}
                              </div>
                            )}
                          </>
                        )}
                        {order.tracking_number && (
                          <span className="ml-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-mono font-medium" title={`${order.courier_name}: ${order.tracking_number}`}>
                            ✓ {order.courier_name}
                          </span>
                        )}
                        {canManageOrders && (
                          <button onClick={() => handleDeleteOrder(order.order_id)} className="p-1.5 rounded hover:bg-destructive/10 text-destructive" title="Delete">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filtered.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">No orders found</p>}
          </div>
        </>
      )}

      {/* Order Detail Slide-over */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-foreground/50" onClick={() => { setSelectedOrder(null); setCourierChoice(null); }} />
          <div className="absolute right-0 top-0 bottom-0 w-full max-w-md bg-background shadow-xl overflow-y-auto">
            <div className="p-4 border-b flex items-center justify-between sticky top-0 bg-background z-10">
              <h3 className="font-heading font-bold">Order {selectedOrder.order_id}</h3>
              <button onClick={() => { setSelectedOrder(null); setCourierChoice(null); }}><X className="w-5 h-5" /></button>
            </div>
            <div className="p-4 space-y-4">
              <div>
                <label className="text-xs font-medium text-muted-foreground block mb-1">Update Status</label>
                <select value={selectedOrder.status} onChange={e => handleStatusChange(selectedOrder.order_id, e.target.value)}
                  disabled={!canManageOrders}
                  className="w-full px-3 py-2 text-sm border rounded-lg bg-background disabled:opacity-60 disabled:cursor-not-allowed">
                  {Object.entries(statusLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>

              <div className="border rounded-lg p-3 space-y-1.5">
                <h4 className="text-xs font-medium text-muted-foreground uppercase">Customer Info</h4>
                <p className="text-sm font-medium">{selectedOrder.customer_name}</p>
                <p className="text-sm text-muted-foreground">{selectedOrder.customer_phone}</p>
                <p className="text-sm text-muted-foreground">{selectedOrder.address}, {selectedOrder.district}</p>
              </div>

              {/* Fraud Status Section */}
              <div className={`border rounded-lg p-3 space-y-2 ${
                fraudData?.riskLevel === 'high' ? 'border-destructive/50 bg-destructive/5' :
                fraudData?.riskLevel === 'medium' ? 'border-yellow-500/50 bg-yellow-50/50' :
                fraudData ? 'border-emerald-500/50 bg-emerald-50/50' : ''
              }`}>
                <h4 className="text-xs font-medium text-muted-foreground uppercase flex items-center gap-1.5">
                  {fraudData?.riskLevel === 'high' ? <ShieldAlert className="w-3.5 h-3.5 text-destructive" /> :
                   fraudData?.riskLevel === 'medium' ? <AlertTriangle className="w-3.5 h-3.5 text-yellow-600" /> :
                   <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />}
                  Fraud Check
                </h4>
                {fraudLoading ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> চেক করা হচ্ছে...
                  </div>
                ) : fraudData ? (
                  <>
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                        fraudData.riskLevel === 'high' ? 'bg-destructive/10 text-destructive' :
                        fraudData.riskLevel === 'medium' ? 'bg-yellow-100 text-yellow-800' :
                        'bg-emerald-100 text-emerald-800'
                      }`}>
                        {fraudData.riskLevel === 'high' ? '🔴 High Risk' : fraudData.riskLevel === 'medium' ? '🟡 Medium Risk' : '🟢 Safe'}
                      </span>
                      <span className="text-xs text-muted-foreground">Score: {fraudData.riskScore}</span>
                      {fraudData.codBlocked && <span className="text-[10px] px-1.5 py-0.5 rounded bg-destructive/10 text-destructive font-medium">COD Blocked</span>}
                    </div>
                    {fraudData.courierData.map((c, i) => (
                      <div key={i} className="text-xs space-y-1 pt-1 border-t border-border/50">
                        <p className="font-medium capitalize">{c.source}</p>
                        {c.available ? (
                          <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-muted-foreground">
                            <span>মোট পার্সেল: {c.totalParcels}</span>
                            <span>ডেলিভারি: {c.totalDelivered}</span>
                            <span>রিটার্ন: {c.totalReturned}</span>
                            <span>বাতিল: {c.totalCancelled}</span>
                            <span>ডেলিভারি রেট: {c.deliveryRate}%</span>
                            <span>রিটার্ন রেট: {c.returnRate}%</span>
                          </div>
                        ) : (
                          <p className="text-muted-foreground">❌ {c.error || 'Unavailable'}</p>
                        )}
                      </div>
                    ))}
                    {fraudData.courierData.length === 0 && (
                      <p className="text-xs text-muted-foreground">কোনো কুরিয়ার ডেটা পাওয়া যায়নি</p>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">ফ্রড চেক ডেটা পাওয়া যায়নি</p>
                )}
              </div>

              <div className="border rounded-lg p-3 space-y-1.5">
                <h4 className="text-xs font-medium text-muted-foreground uppercase">Products</h4>
                {selectedOrder.items && selectedOrder.items.length > 0 ? (
                  selectedOrder.items.map((item, idx) => (
                    <div key={idx} className="text-sm">
                      <p className="font-medium">{item.product_name}</p>
                      <p className="text-muted-foreground">Qty: {item.quantity} × ৳{Number(item.price).toLocaleString()}</p>
                      {item.variant && <p className="text-muted-foreground text-xs">Variant: {item.variant}</p>}
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">No items data</p>
                )}
              </div>

              <div className="border rounded-lg p-3 space-y-1.5">
                <h4 className="text-xs font-medium text-muted-foreground uppercase">Payment</h4>
                <p className="text-sm">Method: <span className="font-medium uppercase">{selectedOrder.payment}</span></p>
                {selectedOrder.payment_phone && <p className="text-sm">Phone: {selectedOrder.payment_phone}</p>}
                {selectedOrder.payment_txn_id && <p className="text-sm">TxnID: {selectedOrder.payment_txn_id}</p>}
              </div>

              <div className="border rounded-lg p-3 space-y-1.5">
                <h4 className="text-xs font-medium text-muted-foreground uppercase">Order Summary</h4>
                <div className="flex justify-between text-sm"><span>Subtotal</span><span>৳{Number(selectedOrder.subtotal).toLocaleString()}</span></div>
                <div className="flex justify-between text-sm"><span>Delivery</span><span>{Number(selectedOrder.delivery) === 0 ? 'Free' : `৳${selectedOrder.delivery}`}</span></div>
                <div className="flex justify-between text-sm font-bold border-t pt-1.5"><span>Total</span><span>৳{Number(selectedOrder.total).toLocaleString()}</span></div>
              </div>

              {selectedOrder.tracking_number && (
                <div className="border rounded-lg p-3 space-y-1.5">
                  <h4 className="text-xs font-medium text-muted-foreground uppercase flex items-center gap-1.5">
                    <CheckCircle className="w-3.5 h-3.5 text-emerald-600" /> Tracking
                  </h4>
                  <p className="text-sm">Courier: <span className="font-medium">{selectedOrder.courier_name}</span></p>
                  <p className="text-sm font-mono bg-secondary/50 px-2 py-1 rounded">{selectedOrder.tracking_number}</p>
                </div>
              )}

              {canManageOrders && canSendToCourier(selectedOrder) && hasCourier && !selectedOrder.tracking_number && (
                <div className="border-2 border-dashed border-primary/30 rounded-lg p-3 space-y-3">
                  <h4 className="text-xs font-medium text-muted-foreground uppercase flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 text-primary" /> Send to Courier
                  </h4>
                  <div className="flex gap-2">
                    {hasPathao && (
                      <Button size="sm" variant={courierChoice === 'pathao' ? 'default' : 'outline'}
                        onClick={() => setCourierChoice('pathao')} disabled={sendingCourier} className="flex-1">🚚 Pathao</Button>
                    )}
                    {hasSteadfast && (
                      <Button size="sm" variant={courierChoice === 'steadfast' ? 'default' : 'outline'}
                        onClick={() => setCourierChoice('steadfast')} disabled={sendingCourier} className="flex-1">📦 Steadfast</Button>
                    )}
                    {hasRedx && (
                      <Button size="sm" variant={courierChoice === 'redx' ? 'default' : 'outline'}
                        onClick={() => setCourierChoice('redx')} disabled={sendingCourier} className="flex-1">🔴 RedX</Button>
                    )}
                  </div>
                  {courierChoice && (
                    <Button size="sm" className="w-full" disabled={sendingCourier}
                      onClick={() => handleSendToCourier(selectedOrder, courierChoice)}>
                      {sendingCourier ? <><Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> Sending...</> : `Send via ${courierChoice}`}
                    </Button>
                  )}
                </div>
              )}

              {canManageOrders && (
                <Button variant="destructive" size="sm" className="w-full mt-2" onClick={() => handleDeleteOrder(selectedOrder.order_id)}>
                  <Trash2 className="w-4 h-4 mr-1.5" /> অর্ডার মুছে ফেলুন
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
