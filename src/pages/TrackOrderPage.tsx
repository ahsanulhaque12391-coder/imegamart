import { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useSearchParams } from 'react-router-dom';
import BackButton from '@/components/ui/back-button';
import { Search, Package, Truck, CheckCircle, Clock, XCircle, MapPin, CreditCard, ChevronRight, Loader2, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

interface TrackedOrder {
  orderId: string;
  customerName: string;
  district: string;
  status: string;
  trackingNumber: string | null;
  courierName: string | null;
  subtotal: number;
  delivery: number;
  discount: number;
  total: number;
  payment: string;
  createdAt: string;
  items: { product_name: string; variant: string | null; quantity: number; price: number; total: number }[];
}

const STATUS_ICONS: Record<string, React.ReactNode> = {
  pending: <Clock className="w-5 h-5" />,
  confirmed: <CheckCircle className="w-5 h-5" />,
  processing: <Package className="w-5 h-5" />,
  shipped: <Truck className="w-5 h-5" />,
  delivered: <CheckCircle className="w-5 h-5" />,
  cancelled: <XCircle className="w-5 h-5" />,
  returned: <XCircle className="w-5 h-5" />,
};

const STATUS_COLORS: Record<string, string> = {
  pending: 'text-yellow-600 bg-yellow-50 border-yellow-200',
  confirmed: 'text-blue-600 bg-blue-50 border-blue-200',
  processing: 'text-purple-600 bg-purple-50 border-purple-200',
  shipped: 'text-indigo-600 bg-indigo-50 border-indigo-200',
  delivered: 'text-green-600 bg-green-50 border-green-200',
  cancelled: 'text-red-600 bg-red-50 border-red-200',
  returned: 'text-orange-600 bg-orange-50 border-orange-200',
};

const STATUS_STEPS: Record<string, number> = {
  pending: 1, confirmed: 2, processing: 3, shipped: 4, delivered: 5, cancelled: 0, returned: 0,
};

const STEP_KEYS = ['pending', 'confirmed', 'processing', 'shipped', 'delivered'];
const STEP_ICONS = [Clock, CheckCircle, Package, Truck, CheckCircle];
const STEP_LABEL_KEYS = ['track.stepReceived', 'track.confirmed', 'track.processing', 'track.shipped', 'track.delivered'];

export default function TrackOrderPage() {
  const { t, lang } = useI18n();
  const [searchParams] = useSearchParams();
  const [orderId, setOrderId] = useState(searchParams.get('oid') || '');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [searched, setSearched] = useState(false);
  const [orders, setOrders] = useState<TrackedOrder[]>([]);

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone.trim()) {
      setError(t('track.phoneRequired'));
      return;
    }
    setLoading(true);
    setError('');
    setOrder(null);
    setOrders([]);
    setSearched(true);

    try {
      const params = new URLSearchParams({ phone: phone.trim() });
      if (orderId.trim()) params.set('order_id', orderId.trim());
      const res = await fetch(`/api/track-order.php?${params}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || t('track.notFound'));
      } else if (data.order) {
        setOrder(data.order);
      } else if (data.orders) {
        setOrders(data.orders);
      }
    } catch {
      setError(t('track.serverError'));
    } finally {
      setLoading(false);
    }
  };

  const selectOrder = (o: TrackedOrder) => {
    setOrder(o);
    setOrders([]);
    setOrderId(o.orderId);
  };

  const currentStep = order ? (STATUS_STEPS[order.status] ?? 0) : 0;
  const isCancelled = order?.status === 'cancelled' || order?.status === 'returned';
  const statusLabel = order ? t(`track.${order.status}`) : '';
  const statusColor = order ? (STATUS_COLORS[order.status] || STATUS_COLORS.pending) : '';
  const statusIcon = order ? (STATUS_ICONS[order.status] || STATUS_ICONS.pending) : null;

  const paymentLabel = order?.payment === 'cod' ? t('track.cod') : order?.payment === 'bkash' ? 'bKash' : order?.payment === 'nagad' ? 'Nagad' : order?.payment;
  const dateLang = lang === 'en' ? 'en-US' : 'bn-BD';

  return (
    <>
      <Helmet>
        <title>{t('track.metaTitle')}</title>
        <meta name="description" content={t('track.metaDesc')} />
        <link rel="canonical" href="https://imegamartbd.com/track-order" />
      </Helmet>
      <main className="container max-w-2xl py-6 md:py-10 px-4">
        <nav className="flex items-center gap-1 text-xs text-muted-foreground mb-6">
          <BackButton className="md:hidden mr-1" fallback="/" />
          <Link to="/" className="hover:text-primary hidden md:inline">{t('nav.home')}</Link>
          <ChevronRight className="w-3 h-3 hidden md:inline" />
          <span className="text-foreground font-medium">{t('track.breadcrumb')}</span>
        </nav>

        <div className="text-center mb-8">
          <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
            <Truck className="w-8 h-8 text-primary" />
          </div>
          <h1 className="text-2xl md:text-3xl font-heading font-bold mb-2">{t('track.title')}</h1>
          <p className="text-muted-foreground text-sm">{t('track.subtitle')}</p>
        </div>

        <form onSubmit={handleTrack} className="border rounded-2xl p-5 mb-6 space-y-3">
          <div>
            <label htmlFor="track-phone" className="text-sm font-medium mb-1 block">{t('track.phone')} <span className="text-destructive">*</span></label>
            <input id="track-phone" type="tel" value={phone} onChange={e => { setPhone(e.target.value); setError(''); }}
              className="w-full px-4 py-3 text-sm border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/30"
              placeholder={t('track.phonePlaceholder')} />
          </div>
          <div>
            <label htmlFor="track-oid" className="text-sm font-medium mb-1 block">{t('track.orderId')} <span className="text-muted-foreground text-xs">({t('track.optional')})</span></label>
            <input id="track-oid" value={orderId} onChange={e => { setOrderId(e.target.value); setError(''); }}
              className="w-full px-4 py-3 text-sm border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/30 font-mono"
              placeholder={t('track.orderIdPlaceholder')} />
          </div>
          {error && (
            <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/5 border border-destructive/20 rounded-xl p-3">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <Button type="submit" className="w-full h-12 text-base gap-2" disabled={loading}>
            {loading ? <><Loader2 className="w-4 h-4 animate-spin" /> {t('track.searching')}</> : <><Search className="w-4 h-4" /> {t('track.trackBtn')}</>}
          </Button>
        </form>

        {order && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className={`flex items-center gap-3 border rounded-2xl p-4 ${statusColor}`}>
              {statusIcon}
              <div>
                <p className="font-bold text-base">{t('track.orderHash')}{order.orderId}</p>
                <p className="text-sm font-medium">{t('track.status')}: {statusLabel}</p>
              </div>
            </div>

            {!isCancelled && (
              <div className="border rounded-2xl p-5">
                <h3 className="font-heading font-bold text-sm mb-4">{t('track.deliveryProgress')}</h3>
                <div className="flex items-center justify-between relative">
                  <div className="absolute top-5 left-[10%] right-[10%] h-0.5 bg-border" />
                  <div className="absolute top-5 left-[10%] h-0.5 bg-primary transition-all duration-500" style={{ width: `${Math.max(0, (currentStep - 1) / 4) * 80}%` }} />
                  {STEP_KEYS.map((key, i) => {
                    const StepIcon = STEP_ICONS[i];
                    const isActive = currentStep >= i + 1;
                    const isCurrent = currentStep === i + 1;
                    return (
                      <div key={key} className="flex flex-col items-center relative z-10">
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center border-2 transition-all ${
                          isCurrent ? 'bg-primary text-primary-foreground border-primary scale-110 shadow-md' :
                          isActive ? 'bg-primary text-primary-foreground border-primary' :
                          'bg-background text-muted-foreground border-border'
                        }`}>
                          <StepIcon className="w-4 h-4" />
                        </div>
                        <span className={`text-[10px] md:text-xs mt-2 font-medium text-center ${isActive ? 'text-primary' : 'text-muted-foreground'}`}>
                          {t(STEP_LABEL_KEYS[i])}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {order.trackingNumber && (
              <div className="border rounded-2xl p-4 flex items-center gap-3 bg-secondary/30">
                <Truck className="w-5 h-5 text-primary shrink-0" />
                <div>
                  <p className="text-sm font-medium">{order.courierName || t('track.courier')}</p>
                  <p className="text-xs text-muted-foreground">{t('track.tracking')}: <span className="font-mono font-bold text-foreground">{order.trackingNumber}</span></p>
                </div>
              </div>
            )}

            <div className="border rounded-2xl overflow-hidden">
              <div className="bg-secondary/50 px-4 py-3 border-b">
                <h3 className="font-heading font-bold text-sm flex items-center gap-2">
                  <Package className="w-4 h-4" /> {t('track.orderedItems')}
                </h3>
              </div>
              <div className="divide-y">
                {order.items.map((item, i) => (
                  <div key={i} className="flex items-center justify-between p-4">
                    <div>
                      <p className="text-sm font-medium">{item.product_name}</p>
                      {item.variant && <p className="text-xs text-muted-foreground">{item.variant}</p>}
                      <p className="text-xs text-muted-foreground">{t('track.qty')}: {item.quantity}</p>
                    </div>
                    <p className="text-sm font-bold">৳{Number(item.total).toLocaleString()}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="border rounded-2xl p-4">
              <h3 className="font-heading font-bold text-sm mb-3">{t('track.paymentSummary')}</h3>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">{t('track.subtotal')}</span><span>৳{order.subtotal.toLocaleString()}</span></div>
                {order.discount > 0 && <div className="flex justify-between text-green-600"><span>{t('track.discount')}</span><span>-৳{order.discount.toLocaleString()}</span></div>}
                <div className="flex justify-between"><span className="text-muted-foreground">{t('track.delivery')}</span><span>{order.delivery === 0 ? t('track.free') : `৳${order.delivery}`}</span></div>
                <div className="flex justify-between font-bold text-base border-t pt-2"><span>{t('track.total')}</span><span className="text-primary">৳{order.total.toLocaleString()}</span></div>
                <div className="flex items-center gap-2 mt-2 pt-2 border-t text-muted-foreground">
                  <CreditCard className="w-4 h-4" /><span>{paymentLabel}</span>
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3 text-sm text-muted-foreground border rounded-2xl p-4">
              <MapPin className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p><span className="font-medium text-foreground">{order.customerName}</span></p>
                <p>{order.district}</p>
                <p className="text-xs mt-1">{t('track.orderDate')}: {new Date(order.createdAt).toLocaleDateString(dateLang, { year: 'numeric', month: 'long', day: 'numeric' })}</p>
              </div>
            </div>
          </div>
        )}

        {orders.length > 0 && (
          <div className="space-y-3 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <h3 className="font-heading font-bold text-sm text-muted-foreground">{t('track.ordersFound', { count: orders.length })}</h3>
            {orders.map(o => {
              const sc = STATUS_COLORS[o.status] || STATUS_COLORS.pending;
              return (
                <button key={o.orderId} onClick={() => selectOrder(o)}
                  className="w-full text-left border rounded-2xl p-4 hover:border-primary/40 hover:shadow-sm transition-all flex items-center justify-between">
                  <div>
                    <p className="text-sm font-mono font-bold">#{o.orderId}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {new Date(o.createdAt).toLocaleDateString(dateLang)} — ৳{o.total.toLocaleString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`px-2.5 py-1 rounded-full text-[11px] font-medium border ${sc}`}>{t(`track.${o.status}`)}</span>
                    <ChevronRight className="w-4 h-4 text-muted-foreground" />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {searched && !loading && !order && orders.length === 0 && !error && (
          <div className="text-center py-8 text-muted-foreground">
            <Search className="w-12 h-12 mx-auto mb-3 opacity-30" />
            <p>{t('track.noOrders')}</p>
          </div>
        )}
      </main>
    </>
  );
}
