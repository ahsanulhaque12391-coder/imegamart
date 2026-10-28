import { useState } from 'react';
import { paymentMethodLabel } from '@/lib/paymentMethods';
import { PaymentMethodName } from '@/components/payment/PaymentLogo';
import { Helmet } from 'react-helmet-async';
import { useSearchParams } from 'react-router-dom';
import { Search, Package, Truck, CheckCircle, Clock, XCircle, MapPin, CreditCard, ChevronRight, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/checkout/CheckoutFields';
import PolicyLayout from '@/components/common/PolicyLayout';
import { areaLabelEn, districtLabelEn } from '@/lib/areas';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { cn } from '@/lib/utils';
import { normalizeBdPhone } from '@/lib/checkoutDraft';
import { SITE_ORIGIN } from '@/lib/siteOrigin';

interface TrackedOrder {
  orderId: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  /** Exactly what the customer typed at checkout, read back to them. */
  address: string;
  deliveryArea: string;
  district: string;
  deliveryZone: string;
  deliveryZoneLabel: string;
  status: string;
  trackingNumber: string | null;
  courierName: string | null;
  subtotal: number;
  delivery: number;
  discount: number;
  total: number;
  couponCode: string;
  payment: string;
  paymentStatus: string;
  /** Their own send-money evidence, so they can check what we received. */
  paymentPhone: string;
  paymentTxnId: string;
  createdAt: string;
  confirmedAt: string | null;
  paidAt: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  items: { product_name: string; variant: string | null; quantity: number; price: number; total: number }[];
}

/** The phone-only lookup returns only this much; details need the order ID too. */
interface TrackedOrderSummary {
  orderId: string;
  status: string;
  total: number;
  createdAt: string;
  itemCount: number;
}

const STATUS_TONE: Record<string, string> = {
  delivered: 'border-success/40 bg-success/5 text-success',
  cancelled: 'border-destructive/40 bg-destructive/5 text-destructive',
  returned: 'border-destructive/40 bg-destructive/5 text-destructive',
};
const NEUTRAL_TONE = 'border-border bg-secondary text-foreground';
const STATUS_STEPS: Record<string, number> = { pending: 1, confirmed: 2, processing: 3, shipped: 4, delivered: 5, cancelled: 0, returned: 0 };
const STEP_KEYS = ['pending', 'confirmed', 'processing', 'shipped', 'delivered'];
const STEP_ICONS = [Clock, CheckCircle, Package, Truck, CheckCircle];
const STEP_LABEL_KEYS = ['track.stepReceived', 'track.confirmed', 'track.processing', 'track.shipped', 'track.delivered'];

export default function TrackOrderPage() {
  const { t, lang } = useI18n();
  const fmt = useFormat();
  const [searchParams] = useSearchParams();
  const [orderId, setOrderId] = useState(searchParams.get('oid') || '');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [orders, setOrders] = useState<TrackedOrderSummary[]>([]);

  // Server rules: track-order.php validates the number; phone alone gives a summary
  // list, order ID + phone gives the full order.
  const lookup = async (clean: string, oid: string, keepList = false) => {
    setLoading(true); setError(''); setOrder(null);
    if (!keepList) setOrders([]);
    try {
      const params = new URLSearchParams({ phone: clean });
      if (oid) params.set('order_id', oid);
      const res = await fetch(`/api/track-order.php?${params}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) setError(data.error || t('track.notFound'));
      else if (data.order) { setOrder(data.order); setOrders([]); }
      else if (data.orders) setOrders(data.orders);
    } catch {
      setError(t('track.serverError'));
    } finally {
      setLoading(false);
    }
  };

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const clean = normalizeBdPhone(phone);
    if (!clean) { setError(t('track.phoneRequired')); return; }
    await lookup(clean, orderId.trim());
  };

  // A row in the summary list: fetch that order's details with its ID + the same phone.
  const openOrder = (oid: string) => {
    const clean = normalizeBdPhone(phone);
    if (!clean || loading) return;
    setOrderId(oid);
    void lookup(clean, oid, true);
  };

  const currentStep = order ? (STATUS_STEPS[order.status] ?? 0) : 0;
  const isCancelled = order?.status === 'cancelled' || order?.status === 'returned';
  const paymentLabel = order?.payment ? paymentMethodLabel(order.payment, t('track.cod')) : undefined;
  const dateLang = lang === 'en' ? 'en-US' : 'bn-BD';

  return (
    <>
      <Helmet>
        <title>{t('track.metaTitle')}</title>
        <meta name="description" content={t('track.metaDesc')} />
        <link rel="canonical" href={`${SITE_ORIGIN}/track-order`} />
      </Helmet>
      <PolicyLayout title={t('track.title')}>
        <form onSubmit={handleTrack} noValidate className="surface space-y-4 p-4 md:p-6">
          <p className="text-[15px] text-muted-foreground">{t('track.subtitle')}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="track-phone" className="field-label">{t('track.phone')}</label>
              <input id="track-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder={t('track.phonePlaceholder')}
                value={phone} onChange={(e) => { setPhone(e.target.value); setError(''); }}
                aria-invalid={error && !phone ? true : undefined} aria-describedby={error ? 'track-error' : undefined}
                className="field-control tabular-nums" />
            </div>
            <div>
              <label htmlFor="track-oid" className="field-label">{t('track.orderId')} <span className="font-normal text-muted-foreground">({t('track.optional')})</span></label>
              <input id="track-oid" autoCapitalize="characters" spellCheck={false} placeholder={t('track.orderIdPlaceholder')}
                value={orderId} onChange={(e) => { setOrderId(e.target.value); setError(''); }} className="field-control font-mono" />
            </div>
          </div>
          <div aria-live="polite"><FieldError id="track-error" message={error} /></div>
          <Button type="submit" size="lg" className="w-full sm:w-auto" disabled={loading}>
            {loading ? <><Loader2 className="animate-spin" aria-hidden="true" />{t('track.searching')}</> : <><Search aria-hidden="true" />{t('track.trackBtn')}</>}
          </Button>
        </form>

        {order && (
          <section className="space-y-4" aria-label={`${t('track.orderHash')}${order.orderId}`}>
            <div className={cn('flex items-center gap-3 rounded-card border p-4', STATUS_TONE[order.status] || NEUTRAL_TONE)}>
              {isCancelled ? <XCircle className="h-6 w-6 shrink-0" aria-hidden="true" /> : <Package className="h-6 w-6 shrink-0" aria-hidden="true" />}
              <div>
                <p className="font-mono text-base font-bold">{t('track.orderHash')}{order.orderId}</p>
                <p className="text-[15px] font-medium">{t('track.status')}: {t(`track.${order.status}`)}</p>
              </div>
            </div>

            {!isCancelled && (
              <div className="surface p-4">
                <h2 className="!text-base">{t('track.deliveryProgress')}</h2>
                <ol className="mt-3 grid grid-cols-5 gap-1">
                  {STEP_KEYS.map((key, i) => {
                    const StepIcon = STEP_ICONS[i];
                    const done = currentStep >= i + 1;
                    return (
                      <li key={key} className="flex flex-col items-center gap-1.5 text-center" aria-current={currentStep === i + 1 ? 'step' : undefined}>
                        <span className={cn('inline-flex h-10 w-10 items-center justify-center rounded-full border-2', done ? 'border-foreground bg-foreground text-background' : 'border-border text-muted-foreground')}>
                          <StepIcon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className={cn('text-xs leading-tight md:text-sm', done ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{t(STEP_LABEL_KEYS[i])}</span>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}

            {order.trackingNumber && (
              <div className="surface flex items-center gap-3 p-4">
                <Truck className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <p className="text-[15px]">{order.courierName || t('track.courier')} — {t('track.tracking')}: <span className="font-mono font-bold">{order.trackingNumber}</span></p>
              </div>
            )}

            <div className="surface overflow-hidden">
              <h2 className="!mb-0 border-b border-border px-4 py-3 !text-base">{t('track.orderedItems')}</h2>
              <ul className="divide-y divide-border">
                {order.items.map((item, i) => (
                  <li key={i} className="flex items-start justify-between gap-3 p-4 text-[15px]">
                    <div>
                      <p className="font-medium">{item.product_name}</p>
                      {item.variant && <p className="text-sm text-muted-foreground">{item.variant}</p>}
                      <p className="text-sm text-muted-foreground">{t('track.qty')}: {fmt.number(item.quantity)}</p>
                    </div>
                    <p className="font-semibold tabular-nums">{fmt.price(Number(item.total))}</p>
                  </li>
                ))}
              </ul>
            </div>

            <div className="surface p-4">
              <h2 className="!text-base">{t('track.paymentSummary')}</h2>
              <dl className="mt-2 space-y-2 text-[15px]">
                <div className="flex justify-between"><dt className="text-muted-foreground">{t('track.subtotal')}</dt><dd className="tabular-nums">{fmt.price(order.subtotal)}</dd></div>
                {order.discount > 0 && <div className="flex justify-between text-success"><dt>{t('track.discount')}</dt><dd className="tabular-nums">−{fmt.price(order.discount)}</dd></div>}
                <div className="flex justify-between"><dt className="text-muted-foreground">{t('track.delivery')}</dt><dd className="tabular-nums">{order.delivery === 0 ? t('track.free') : fmt.price(order.delivery)}</dd></div>
                <div className="flex justify-between border-t border-border pt-2 text-lg font-bold"><dt>{t('track.total')}</dt><dd className="tabular-nums">{fmt.price(order.total)}</dd></div>
                <div className="flex items-center gap-2 border-t border-border pt-2 text-muted-foreground"><CreditCard className="h-4 w-4" aria-hidden="true" /><dt className="sr-only">{t('checkout.paymentMethod')}</dt><dd><PaymentMethodName method={order.payment} label={paymentLabel} /></dd></div>
                {order.couponCode && (
                  <div className="flex justify-between text-muted-foreground"><dt>{t('track.coupon')}</dt><dd className="font-mono">{order.couponCode}</dd></div>
                )}
                {/* The customer's own send-money details, read back so they can
                    confirm we received the transaction they actually sent
                    without having to phone the shop. */}
                {(order.paymentPhone || order.paymentTxnId) && (
                  <>
                    {order.paymentPhone && (
                      <div className="flex justify-between text-muted-foreground"><dt>{t('track.senderNumber')}</dt><dd className="tabular-nums">{order.paymentPhone}</dd></div>
                    )}
                    {order.paymentTxnId && (
                      <div className="flex justify-between gap-3 text-muted-foreground"><dt>{t('track.txnId')}</dt><dd className="break-all font-mono">{order.paymentTxnId}</dd></div>
                    )}
                  </>
                )}
              </dl>
            </div>

            <div className="surface flex items-start gap-3 p-4 text-[15px]">
              <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-medium">{order.customerName}</p>
                <p className="text-muted-foreground tabular-nums">{order.customerPhone}</p>
                {order.customerEmail && <p className="break-all text-muted-foreground">{order.customerEmail}</p>}
                {order.address && <p className="mt-1 text-muted-foreground">{order.address}</p>}
                <p className="text-muted-foreground">
                  {[areaLabelEn(order.deliveryArea), districtLabelEn(order.district)].filter(Boolean).join(', ')}
                  {order.deliveryZoneLabel && <span className="text-sm"> · {order.deliveryZoneLabel}</span>}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">{t('track.orderDate')}: {new Date(order.createdAt).toLocaleDateString(dateLang, { year: 'numeric', month: 'long', day: 'numeric' })}</p>
              </div>
            </div>
          </section>
        )}

        {orders.length > 0 && (
          <section className="space-y-3">
            <h2 className="!text-base">{t('track.ordersFound', { count: fmt.number(orders.length) })}</h2>
            <ul className="space-y-2">
              {orders.map((o) => (
                <li key={o.orderId}>
                  <button type="button" onClick={() => openOrder(o.orderId)} disabled={loading}
                    className="surface flex min-h-16 w-full items-center justify-between gap-3 p-4 text-left transition-colors hover:border-foreground/30 disabled:opacity-60">
                    <span>
                      <span className="block font-mono font-bold">#{o.orderId}</span>
                      <span className="block text-sm text-muted-foreground">{new Date(o.createdAt).toLocaleDateString(dateLang)} — {fmt.price(o.total)}{o.itemCount > 0 && ` · ${t('track.qty')}: ${fmt.number(o.itemCount)}`}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className={cn('rounded-md border px-2 py-1 text-sm font-medium', STATUS_TONE[o.status] || NEUTRAL_TONE)}>{t(`track.${o.status}`)}</span>
                      <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </PolicyLayout>
    </>
  );
}
