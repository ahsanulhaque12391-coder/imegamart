import { useCallback, useEffect, useRef, useState } from 'react';
import { X, Loader2, Truck, Trash2, History, CheckCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { PaymentMethodName } from '@/components/payment/PaymentLogo';
import ConfirmDialog, { type ConfirmRequest } from '@/components/admin/ConfirmDialog';
import { getErrorMessage } from '@/lib/errors';
import { areaLabelBn } from '@/lib/areas';
import { SameTxnWarning } from './OrderCard';
import { useI18n } from '@/lib/i18n';
import {
  getOrderDetail, getOrderTimeline, updateOrderState, sendTestPurchase, resendPurchase, OrderActionError,
  FULFILMENT_LABELS, PAYMENT_STATUS_LABELS, SETTLEMENT_LABELS, PURCHASE_PLATFORM_LABELS, PURCHASE_STATUS_LABELS,
  type OrderDetail, type TimelineEntry, type Fulfilment, type TestPurchaseResult, type PurchasePlatform,
} from './ordersApi';

const taka = (n: number) => `৳${Number(n || 0).toLocaleString('en-IN')}`;

const DIMENSION_LABELS: Record<string, string> = {
  fulfilment: 'Status', payment: 'Payment', settlement: 'Settlement', note: 'Note', stock: 'Back in stock',
};

function labelFor(dimension: string, value: string | null): string {
  if (!value) return '—';
  if (dimension === 'fulfilment') return FULFILMENT_LABELS[value as Fulfilment] ?? value;
  if (dimension === 'payment') return PAYMENT_STATUS_LABELS[value] ?? value;
  if (dimension === 'settlement') return SETTLEMENT_LABELS[value] ?? value;
  return value;
}

interface Props {
  orderId: string;
  canDelete: boolean;
  couriers: { pathao: boolean; steadfast: boolean; redx: boolean };
  onSendToCourier: (order: OrderDetail, courier: 'pathao' | 'steadfast' | 'redx') => Promise<void>;
  onDelete: (orderId: string) => Promise<boolean>;
  onClose: () => void;
  onChanged: () => void;
}

/**
 * One order: items, money, and the three independent dimensions — fulfilment,
 * payment and COD settlement — each changed only through legal transitions,
 * with stale-edit protection and a full timeline.
 */
export default function OrderDetailPanel({ orderId, canDelete, couriers, onSendToCourier, onDelete, onClose, onChanged }: Props) {
  const { t } = useI18n();
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [noteVisible, setNoteVisible] = useState(false);
  const [courierBusy, setCourierBusy] = useState(false);
  const [testPurchase, setTestPurchase] = useState<TestPurchaseResult | null>(null);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [d, t] = await Promise.all([getOrderDetail(orderId), getOrderTimeline(orderId)]);
      setDetail(d);
      setTimeline(t);
    } catch (err) {
      setLoadError(getErrorMessage(err) || 'Could not load the order.');
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const change = async (key: string, payload: Parameters<typeof updateOrderState>[0], success: string) => {
    if (busy) return;
    setBusy(key);
    try {
      await updateOrderState(payload);
      toast.success(success);
      setNote('');
      setNoteVisible(false);
      await load();
      onChanged();
    } catch (err) {
      if (err instanceof OrderActionError && err.status === 409) {
        toast.error(err.message || 'The order changed in the meantime.');
        await load();
      } else {
        toast.error(getErrorMessage(err) || 'Could not save the change.');
      }
    } finally {
      setBusy('');
    }
  };

  const handleResendPurchase = async () => {
    setBusy('resend-purchase');
    try {
      const { platforms } = await resendPurchase(orderId);
      const named = (result: string) => Object.keys(platforms).filter((p) => platforms[p] === result).map((p) => PURCHASE_PLATFORM_LABELS[p as PurchasePlatform]).join(', ');
      if (named('failed_retryable')) toast.error(`${named('failed_retryable')} did not accept it. It is tried again by itself for about a day.`);
      if (named('not_configured')) toast.error(`${named('not_configured')} is not set up under Settings → Tracking.`);
      if (named('sent')) toast.success(`Sent to ${named('sent')}.`);
      await load();
    } catch (err) {
      toast.error(getErrorMessage(err) || 'Could not send the Purchase.');
    } finally {
      setBusy('');
    }
  };

  const perms = detail?.permissions;
  // A Purchase exists only for a real order the shop has confirmed.
  const purchase = detail?.purchase && !detail.isTestOrder && !['received', 'cancelled'].includes(detail.fulfilment)
    ? (Object.entries(detail.purchase) as [PurchasePlatform, keyof typeof PURCHASE_STATUS_LABELS | null][]) : [];
  const isCod = detail?.payment === 'cod';
  const courierAllowed = detail && ['received', 'confirmed', 'processing', 'ready_to_ship'].includes(detail.fulfilment) && !detail.tracking;
  const anyCourier = couriers.pathao || couriers.steadfast || couriers.redx;

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-labelledby="order-detail-title">
      <div className="absolute inset-0 bg-foreground/50" onClick={onClose} aria-hidden="true" />
      <div className="absolute inset-y-0 right-0 flex w-full max-w-lg flex-col overflow-y-auto bg-background shadow-xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-background p-4">
          <h3 id="order-detail-title" className="font-heading font-bold">Order {orderId}</h3>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="inline-flex h-10 w-10 items-center justify-center rounded-lg hover:bg-secondary">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {loading && !detail ? (
          <div className="flex flex-1 items-center justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Loading" /></div>
        ) : loadError || !detail ? (
          <div role="alert" className="m-4 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
            {loadError || 'Could not load the order.'}
            <div className="mt-3"><Button size="sm" variant="outline" onClick={() => void load()}>Try again</Button></div>
          </div>
        ) : (
          <div className="space-y-4 p-4">
            {/* Fulfilment */}
            <section className="space-y-2 rounded-lg border p-3" aria-labelledby="od-fulfilment">
              <h4 id="od-fulfilment" className="text-xs font-medium uppercase text-muted-foreground">Status</h4>
              <p className="text-sm font-semibold">{FULFILMENT_LABELS[detail.fulfilment]}</p>
              {detail.nextFulfilment.length > 0 && perms?.confirm ? (
                <div className="flex flex-wrap gap-2">
                  {detail.nextFulfilment.map((to) => {
                    const needsDispatch = to === 'dispatched' && !perms.dispatch;
                    return (
                      <Button key={to} size="sm" variant={to === 'cancelled' || to === 'returned' ? 'outline' : 'default'}
                        disabled={Boolean(busy) || needsDispatch}
                        onClick={() => {
                          const run = () => void change(`f-${to}`, { orderId: detail.orderId, dimension: 'fulfilment', to, rowVersion: detail.rowVersion }, `Status: ${FULFILMENT_LABELS[to]}`);
                          if (to === 'cancelled' || to === 'returned') {
                            setConfirmReq({ title: `Mark the order as "${FULFILMENT_LABELS[to]}"?`, body: `Its products go back into stock.${to === 'returned' ? ' If one came back damaged, lower its stock in Products.' : ''}`, confirmLabel: FULFILMENT_LABELS[to], destructive: to === 'cancelled', onConfirm: run });
                          } else run();
                        }}>
                        {busy === `f-${to}` && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                        {FULFILMENT_LABELS[to]}
                      </Button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">{detail.nextFulfilment.length === 0 ? 'This is a final status.' : 'You may not change the status.'}</p>
              )}
            </section>

            {/* Customer */}
            <section className="space-y-1 rounded-lg border p-3" aria-labelledby="od-customer">
              <h4 id="od-customer" className="text-xs font-medium uppercase text-muted-foreground">Customer</h4>
              <p className="text-sm font-medium">{detail.customerName}</p>
              <p className="text-sm text-muted-foreground tabular-nums">{detail.customerPhone}</p>
              {detail.customerEmail && <p className="break-all text-sm text-muted-foreground">{detail.customerEmail}</p>}
              <p className="text-sm text-muted-foreground">{detail.address}</p>
              {/* Area and zone sit beside the address because the zone is what
                  set the delivery charge — a wrong charge shows up here. */}
              <p className="text-sm text-muted-foreground">
                {[areaLabelBn(detail.deliveryArea), detail.district].filter(Boolean).join(', ')}
              </p>
              {detail.deliveryZone && (
                <p className="text-xs text-muted-foreground">
                  Delivery zone: {t(`zone.${detail.deliveryZone}`)}
                </p>
              )}
            </section>

            {/* Items and money */}
            <section className="space-y-2 rounded-lg border p-3" aria-labelledby="od-items">
              <h4 id="od-items" className="text-xs font-medium uppercase text-muted-foreground">Products</h4>
              <ul className="space-y-1.5">
                {detail.items.map((item, i) => (
                  <li key={i} className="flex justify-between gap-3 text-sm">
                    <span className="min-w-0">
                      <span className="font-medium">{item.name}</span>
                      {item.variant && <span className="block text-xs text-muted-foreground">Option: {item.variant}</span>}
                      <span className="block text-xs text-muted-foreground">{item.quantity} × {taka(item.price)}</span>
                    </span>
                    <span className="shrink-0 tabular-nums">{taka(item.total)}</span>
                  </li>
                ))}
              </ul>
              <dl className="space-y-1 border-t pt-2 text-sm">
                <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{taka(detail.subtotal)}</dd></div>
                {detail.discount > 0 && <div className="flex justify-between"><dt>Discount{detail.couponCode ? ` (${detail.couponCode})` : ''}</dt><dd className="tabular-nums">−{taka(detail.discount)}</dd></div>}
                <div className="flex justify-between"><dt>Delivery</dt><dd className="tabular-nums">{taka(detail.delivery)}</dd></div>
                <div className="flex justify-between font-bold"><dt>Total</dt><dd className="tabular-nums">{taka(detail.total)}</dd></div>
              </dl>
            </section>

            {/* Payment — separate from fulfilment */}
            <section className="space-y-2 rounded-lg border p-3" aria-labelledby="od-payment">
              <h4 id="od-payment" className="text-xs font-medium uppercase text-muted-foreground">Payment</h4>
              <PaymentMethodName method={detail.payment} codLabel="Cash on delivery" className="text-sm font-medium" />
              {/* Automatic orders are settled by PayPulse, so the manual
                  paid/failed actions are refused on them. Saying which mode
                  this order is in explains why. */}
              {detail.verificationMethod === 'paypulse' && (
                <p className="inline-flex items-center rounded bg-secondary px-1.5 py-0.5 text-xs font-medium">
                  Automatic verification (PayPulse)
                </p>
              )}
              {detail.paymentPhone && <p className="text-sm">Sender: <span className="tabular-nums">{detail.paymentPhone}</span></p>}
              {detail.paymentTxnId && <p className="text-sm">TxnID: <span className="font-mono">{detail.paymentTxnId}</span></p>}
              <SameTxnWarning orders={detail.sameTxn} />
              {detail.notes && <p className="rounded-md bg-secondary/60 p-2 text-xs">{detail.notes}</p>}
              <label className="block text-xs font-medium text-muted-foreground" htmlFor="od-payment-status">Payment status</label>
              <select id="od-payment-status" value={detail.paymentStatus} disabled={Boolean(busy) || !perms?.edit}
                onChange={(e) => {
                  const to = e.target.value;
                  const run = () => void change('payment', { orderId: detail.orderId, dimension: 'payment', to, rowVersion: detail.rowVersion }, `Payment: ${PAYMENT_STATUS_LABELS[to] ?? to}`);
                  if (to === 'refunded' || to === 'partially_refunded') {
                    e.target.value = detail.paymentStatus;
                    setConfirmReq({ title: 'Mark as refunded?', confirmLabel: 'Refunded', destructive: true, onConfirm: run });
                  } else run();
                }}
                className="w-full rounded-lg border bg-background px-3 py-2 text-sm disabled:opacity-60">
                {Object.entries(PAYMENT_STATUS_LABELS).map(([value, label]) => (
                  <option key={value} value={value} disabled={(value === 'refunded' || value === 'partially_refunded') && !perms?.refund}>{label}</option>
                ))}
              </select>
              {isCod && (
                <>
                  <label className="block text-xs font-medium text-muted-foreground" htmlFor="od-settlement">COD settlement (has the money reached the shop?)</label>
                  <select id="od-settlement" value={detail.settlement} disabled={Boolean(busy) || !perms?.settle}
                    onChange={(e) => void change('settlement', { orderId: detail.orderId, dimension: 'settlement', to: e.target.value, rowVersion: detail.rowVersion }, `Settlement: ${SETTLEMENT_LABELS[e.target.value]}`)}
                    className="w-full rounded-lg border bg-background px-3 py-2 text-sm disabled:opacity-60">
                    {Object.entries(SETTLEMENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </>
              )}
            </section>

            {/* Courier */}
            {detail.tracking ? (
              <section className="space-y-1 rounded-lg border p-3">
                <h4 className="flex items-center gap-1.5 text-xs font-medium uppercase text-muted-foreground"><CheckCircle className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> Courier</h4>
                <p className="text-sm">{detail.courier}</p>
                <p className="rounded bg-secondary/50 px-2 py-1 font-mono text-sm">{detail.tracking}</p>
              </section>
            ) : courierAllowed && anyCourier && perms?.dispatch && (
              <section className="space-y-2 rounded-lg border-2 border-dashed border-primary/30 p-3" aria-labelledby="od-courier">
                <h4 id="od-courier" className="flex items-center gap-1.5 text-xs font-medium uppercase text-muted-foreground"><Truck className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> Send to courier</h4>
                <div className="flex flex-wrap gap-2">
                  {(['pathao', 'steadfast', 'redx'] as const).filter((c) => couriers[c]).map((c) => (
                    <Button key={c} size="sm" variant="outline" disabled={courierBusy}
                      onClick={async () => {
                        setCourierBusy(true);
                        try {
                          await onSendToCourier(detail, c);
                          await load();
                        } finally {
                          setCourierBusy(false);
                        }
                      }}>
                      {courierBusy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                      {c === 'pathao' ? 'Pathao' : c === 'steadfast' ? 'Steadfast' : 'RedX'}
                    </Button>
                  ))}
                </div>
              </section>
            )}

            {purchase.length > 0 && perms?.resendPurchase && (
              <section className="space-y-2 rounded-lg border p-3" aria-labelledby="od-purchase">
                <h4 id="od-purchase" className="text-xs font-medium uppercase text-muted-foreground">Purchase reported to</h4>
                <dl className="space-y-1 text-sm">
                  {purchase.map(([platform, status]) => (
                    <div key={platform} className="flex justify-between gap-3">
                      <dt>{PURCHASE_PLATFORM_LABELS[platform]}</dt>
                      <dd className={status === 'sent' ? 'font-medium text-success' : status === 'failed' || status === 'retry' ? 'font-medium text-destructive' : 'text-muted-foreground'}>
                        {status ? PURCHASE_STATUS_LABELS[status] : 'Not sent'}
                      </dd>
                    </div>
                  ))}
                </dl>
                {purchase.some(([, status]) => status !== 'sent') && (
                  <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => void handleResendPurchase()}>
                    {busy === 'resend-purchase' && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                    Send again
                  </Button>
                )}
              </section>
            )}

            {/* Test Purchase override — test orders send no Purchase by
                themselves; this sends it once, deliberately, for tracking
                verification. Admin only, idempotent per platform. */}
            {detail.isTestOrder && perms?.testPurchase && (
              <section className="space-y-2 rounded-lg border-2 border-dashed border-amber-500/50 p-3" aria-labelledby="od-test-purchase">
                <h4 id="od-test-purchase" className="text-xs font-medium uppercase text-muted-foreground">Tracking test</h4>
                <p className="text-xs text-muted-foreground">
                  এটা test order — নিজে থেকে Purchase যাবে না। Tracking verify করতে চাইলে একবার পাঠাও:
                  Meta, TikTok আর GA4-তে আসল Purchase event যাবে। আগে পাঠানো থাকলে duplicate যাবে না।
                </p>
                <Button size="sm" variant="outline" disabled={Boolean(busy)}
                  onClick={() => setConfirmReq({
                    title: 'Send test Purchase to Meta, TikTok and GA4 for this order?',
                    body: 'একটা আসল Purchase event যাবে। আগে পাঠানো থাকলে duplicate যাবে না।',
                    confirmLabel: 'Send test Purchase',
                    onConfirm: async () => {
                    setBusy('test-purchase');
                    try {
                      const result = await sendTestPurchase(detail.orderId);
                      setTestPurchase(result);
                      toast.success('Test Purchase processed — see result below.');
                    } catch (err) {
                      toast.error(getErrorMessage(err) || 'Could not send test Purchase.');
                    } finally {
                      setBusy('');
                    }
                    },
                  })}>
                  {busy === 'test-purchase' && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                  Send test Purchase (টেস্ট Purchase পাঠাও)
                </Button>
                {testPurchase && (
                  <p className="rounded bg-secondary/60 p-2 text-xs">
                    {Object.entries(testPurchase.platforms).map(([platform, status]) => `${platform}: ${status}`).join(' · ')}
                    {testPurchase.reason ? ` (${testPurchase.reason})` : ''}
                  </p>
                )}
              </section>
            )}

            {/* Notes */}
            {perms?.edit && (
              <section className="space-y-2 rounded-lg border p-3" aria-labelledby="od-note">
                <h4 id="od-note" className="text-xs font-medium uppercase text-muted-foreground">Add a note</h4>
                <label htmlFor="od-note-text" className="sr-only">Note</label>
                <textarea id="od-note-text" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000}
                  className="w-full rounded-lg border bg-background px-3 py-2 text-sm" placeholder="Internal note" />
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={noteVisible} onChange={(e) => setNoteVisible(e.target.checked)} />
                  Visible to the customer
                </label>
                <Button size="sm" disabled={!note.trim() || Boolean(busy)}
                  onClick={() => void change('note', { orderId: detail.orderId, dimension: 'note', reason: noteVisible ? note.trim() : 'Internal note', internalNote: note.trim(), customerVisible: noteVisible }, 'Note added')}>
                  {busy === 'note' && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" />} Save note
                </Button>
              </section>
            )}

            {/* Timeline */}
            <section className="space-y-2 rounded-lg border p-3" aria-labelledby="od-timeline">
              <h4 id="od-timeline" className="flex items-center gap-1.5 text-xs font-medium uppercase text-muted-foreground"><History className="h-3.5 w-3.5" aria-hidden="true" /> History</h4>
              {timeline.length === 0 ? (
                <p className="text-xs text-muted-foreground">No changes yet.</p>
              ) : (
                <ol className="space-y-2">
                  {timeline.map((entry, i) => (
                    <li key={i} className="border-l-2 border-border pl-3 text-xs">
                      <p className="font-medium">
                        {DIMENSION_LABELS[entry.dimension] ?? entry.dimension}
                        {(entry.from || entry.to) && <>: {labelFor(entry.dimension, entry.from)} → {labelFor(entry.dimension, entry.to)}</>}
                      </p>
                      {entry.reason && <p className="text-muted-foreground">{entry.reason}</p>}
                      {entry.internalNote && <p className="text-muted-foreground">Note: {entry.internalNote}</p>}
                      <p className="text-muted-foreground">{entry.actor || 'System'} · {entry.at}{entry.customerVisible ? ' · customer sees this' : ''}</p>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            {canDelete && (
              <Button variant="destructive" size="sm" className="w-full"
                onClick={async () => { if (await onDelete(detail.orderId)) onClose(); }}>
                <Trash2 className="mr-1.5 h-4 w-4" aria-hidden="true" /> Delete order
              </Button>
            )}
          </div>
        )}
      </div>
      <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
