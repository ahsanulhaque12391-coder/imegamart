import { useEffect, useMemo, useRef, useState } from 'react';
import { paymentMethodLabel } from '@/lib/paymentMethods';
import { PaymentMethodName } from '@/components/payment/PaymentLogo';
import { useLocation, useSearchParams, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { CheckCircle, Copy, ArrowRight, PackageSearch, Loader2, XCircle, Clock, MessageCircle, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import OptimizedImage from '@/components/ui/optimized-image';
import StatusNotice from '@/components/common/StatusNotice';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import confetti from '@/lib/confetti';
import { trackOrderPlaced } from '@/lib/pixelEvents';
import { recordOrder } from '@/lib/fraudChecker';
import { useCart } from '@/contexts/CartContext';
import { clearBuyNowItem } from '@/lib/buyNowItem';
import { clearCheckoutDraft } from '@/lib/checkoutDraft';
import { areaLabelEn, districtLabelEn } from '@/lib/areas';
import { useContactInfo } from '@/hooks/useSettings';
import { useSiteSettings } from '@/lib/siteSettings';
import { resolveWhatsAppNumber, whatsappLink } from '@/lib/whatsapp';
import {
  getPayPulsePending, claimPurchaseTracking,
  fetchPaymentStatus, POLL_DELAYS_MS, type PaymentState,
} from '@/services/paypulseService';

interface OrderDetails {
  orderId: string;
  customerName: string;
  customerPhone: string;
  district: string;
  /** Thana id, or the place the customer wrote. Optional: older stored summaries predate it. */
  area?: string;
  zone?: string;
  address: string;
  items: { productId?: string; productName: string; quantity: number; price: number; variant?: string; image?: string }[];
  subtotal: number;
  delivery: number;
  discount?: number;
  total: number;
  payment: string;
  couponCode?: string;
  buyNow?: boolean;
  eventId?: string;
  itemsValue?: number;
}

/** 'none' = not a payment return at all (cash on delivery, manual MFS). */
type Verification = 'none' | 'checking' | PaymentState;

/**
 * Amounts shown here are the ones returned by orders.php for this order.
 *
 * Two ways in:
 *  - navigate() from checkout, carrying the order in router state (COD and
 *    manual MFS — the order is placed, nothing to verify).
 *  - a redirect back from PayPulse at /order-confirmed?order=REF, where the
 *    summary comes from sessionStorage and the PAYMENT STATE comes from the
 *    server. Landing on this URL confirms nothing by itself: an order is shown
 *    as paid only because status.php said so.
 */
export default function OrderConfirmation() {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { t } = useI18n();
  const fmt = useFormat();
  const { clearCart } = useCart();
  const { data: contactInfo } = useContactInfo();
  const siteSettings = useSiteSettings();

  const navState = location.state as OrderDetails | null;
  // Nothing from the URL is ever rendered; it is only matched against what this
  // browser stored before it left for the payment page.
  const returnRef = (searchParams.get('order') || '').replace(/[^A-Za-z0-9_-]/g, '');

  const order = useMemo<OrderDetails | null>(() => {
    if (navState) return navState;
    if (!returnRef) return null;
    const pending = getPayPulsePending();
    return pending && pending.orderId === returnRef ? pending : null;
  }, [navState, returnRef]);

  const isReturn = Boolean(returnRef) && !navState;
  const [verification, setVerification] = useState<Verification>(isReturn ? 'checking' : 'none');
  const celebrated = useRef(false);

  // ── Ask the server what happened, on a bounded schedule ──────────────────
  // The webhook usually settles the payment before the customer is back, but
  // not always. Each attempt also triggers a server-side reconciliation, so a
  // late webhook is not the only thing that can confirm this order.
  useEffect(() => {
    if (!isReturn || !order?.customerPhone) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;

    const poll = async () => {
      const status = await fetchPaymentStatus(order.orderId, order.customerPhone);
      if (cancelled) return;

      // A manual order landing here means PayPulse was never used for it; the
      // ordinary success screen is the correct answer.
      //
      // The stored summary is deliberately NOT cleared on a verdict: it is what
      // lets a refresh of this page render the same answer instead of "no order
      // found". It is sessionStorage, so it goes when the tab does, and
      // claimPurchaseTracking() — not its absence — is what stops a second
      // Purchase being reported.
      if (status && status.state !== 'pending') {
        setVerification(status.state);
        return;
      }
      if (attempt >= POLL_DELAYS_MS.length) {
        // Out of attempts. "Pending", never "failed" — someone who has paid
        // must not be told they have not.
        setVerification('pending');
        return;
      }
      timer = setTimeout(() => { void poll(); }, POLL_DELAYS_MS[attempt++]);
    };

    void poll();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [isReturn, order?.orderId, order?.customerPhone]);

  // ── Purchase reporting, once per order ───────────────────────────────────
  // Only after the SERVER confirms payment, and only on the first run: a
  // refresh of this page must not send a second Purchase and double the
  // reported revenue.
  const confirmed = verification === 'none' || verification === 'paid' || verification === 'manual';
  useEffect(() => {
    if (!order || !confirmed) return;
    if (!celebrated.current && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) confetti();
    celebrated.current = true;

    // The checkout navigate() path already reported its own Purchase and
    // emptied the basket.
    if (!isReturn) return;

    // The payment went through, so the basket has genuinely been bought. Buy
    // Now only ever held one item outside the cart — clearing the cart there
    // would throw away something the customer never paid for.
    if (order.buyNow) clearBuyNowItem(); else clearCart();
    clearCheckoutDraft();

    if (!claimPurchaseTracking(order.orderId)) return;
    recordOrder(order.customerPhone, order.total);
    trackOrderPlaced(
      order.orderId, order.total,
      order.items.map((i) => ({ id: i.productId || '', quantity: i.quantity, name: i.productName, price: i.price })),
    );
  }, [order, confirmed, isReturn, clearCart]);

  if (!order) {
    // Includes the case where someone types /order-confirmed?order=SOMETHING:
    // with nothing in this browser's own storage there is nothing to show, and
    // no amount of guessing at the reference changes that.
    return (
      <div className="container">
        <StatusNotice title="No order found" description="Use the Track order page to see your order status."
          action={<><Button asChild><Link to="/track-order">{t('support.track')}</Link></Button><Button asChild variant="outline"><Link to="/shop">{t('cart.startShopping')}</Link></Button></>} />
      </div>
    );
  }

  const paymentLabel = paymentMethodLabel(order.payment, t('checkout.cod'));
  const copyId = async () => {
    try { await navigator.clipboard.writeText(order.orderId); toast.success('Order ID copied'); } catch { /* ID remains visible */ }
  };

  const failed = verification === 'failed' || verification === 'expired' || verification === 'cancelled';
  const trackLink = `/track-order?oid=${encodeURIComponent(order.orderId)}`;
  const whatsappNumber = resolveWhatsAppNumber(contactInfo, siteSettings.whatsappUrl);
  const whatsappHref = whatsappNumber ? whatsappLink(whatsappNumber, `Assalamu alaikum, I have a question about my order ${order.orderId}.`) : null;
  const zone = order.zone || (/ঢাকা|dhaka/i.test(order.district) ? 'inside_dhaka' : 'outside_dhaka');

  return (
    <>
      <Helmet>
        <title>{failed ? 'Payment not completed' : 'Order placed'} | I Mega Mart</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      {/* data-clarity-mask: Clarity's recordings never show this customer's name, phone or address. */}
      <div data-clarity-mask="True" className="container max-w-5xl py-8 md:py-12"><div className="overflow-hidden rounded-[20px] border border-border bg-white shadow-[0_18px_50px_-24px_rgba(18,24,38,0.25)] lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(340px,0.85fr)]"><div className="p-5 md:p-8">
        {/* The headline states the SERVER's verdict, not the fact of arriving here. */}
        <div role="status" aria-live="polite">
          {verification === 'checking' && (
            <>
              <Loader2 className="mx-auto h-14 w-14 animate-spin text-muted-foreground" aria-hidden="true" />
              <h1 className="mt-3">{t('pay.verifying')}</h1>
              <p className="mx-auto mt-2 max-w-md text-base text-muted-foreground">{t('pay.verifyingHint')}</p>
            </>
          )}
          {verification === 'pending' && (
            <>
              <Clock className="mx-auto h-14 w-14 text-warning" aria-hidden="true" />
              <h1 className="mt-3">{t('pay.pendingTitle')}</h1>
              <p className="mx-auto mt-2 max-w-md text-base text-muted-foreground">{t('pay.pendingBody')}</p>
            </>
          )}
          {failed && (
            <>
              <XCircle className="mx-auto h-14 w-14 text-destructive" aria-hidden="true" />
              <h1 className="mt-3">
                {verification === 'expired' ? t('pay.expiredTitle')
                  : verification === 'cancelled' ? t('pay.cancelledTitle') : t('pay.failedTitle')}
              </h1>
              <p className="mx-auto mt-2 max-w-md text-base text-muted-foreground">
                {verification === 'expired' ? t('pay.expiredBody')
                  : verification === 'cancelled' ? t('pay.cancelledBody') : t('pay.failedBody')}
              </p>
            </>
          )}
          {confirmed && (
            <>
              <span className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-primary bg-accent"><CheckCircle className="h-7 w-7 text-primary" aria-hidden="true" /></span>
              <p className="mt-4 text-sm text-muted-foreground">{t('track.orderHash')}{order.orderId}</p><h1 className="mt-1 tracking-tight text-[#121826]">{t('thanks.title', { name: order.customerName.split(' ')[0] })}</h1>
              {verification === 'paid' && (
                <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-success/10 px-3 py-1 text-sm font-medium text-success">
                  <CheckCircle className="h-4 w-4" aria-hidden="true" />{t('pay.paidBadge')}
                </p>
              )}
              <p className="mt-2 max-w-md text-base text-muted-foreground">{t('thanks.callConfirm', { phone: order.customerPhone })}</p>
            </>
          )}
        </div>

        {confirmed && !failed && (
          <section className="mt-6 rounded-2xl border border-border bg-white p-5 shadow-[0_1px_3px_rgba(18,24,38,0.05)]">
            <h2 className="!text-lg tracking-tight text-[#121826]">{t('thanks.received')}</h2>
            {order.payment === 'cod' && <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{t('thanks.codExact', { amount: fmt.price(order.total) })}</p>}
            <p className="mt-3 flex items-center gap-2 text-[15px] font-medium"><Truck className="h-5 w-5 text-primary" aria-hidden="true" />{t(`zone.${zone}.time`)}</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button asChild className="h-12 rounded-xl bg-[#121826] px-5 hover:bg-primary"><Link to={trackLink}><PackageSearch aria-hidden="true" />{t('thanks.track')}</Link></Button>
              {whatsappHref && <Button asChild variant="outline" className="h-12 rounded-xl px-5"><a href={whatsappHref} target="_blank" rel="noreferrer"><MessageCircle aria-hidden="true" />{t('thanks.whatsapp')}</a></Button>}
            </div>
          </section>
        )}
        <div className="surface mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
          <div>
            <p className="text-sm text-muted-foreground">{t('track.orderId')}</p>
            <p className="font-mono text-xl font-bold tracking-wide">{order.orderId}</p>
          </div>
          <Button variant="outline" onClick={() => void copyId()}><Copy aria-hidden="true" />Copy</Button>
        </div>

        <section className="surface mt-4 overflow-hidden rounded-2xl" aria-labelledby="oc-items">
          <h2 id="oc-items" className="!mb-0 border-b border-border px-4 py-3 !text-base">{t('track.orderedItems')}</h2>
          <ul className="divide-y divide-border">
            {order.items.map((item, i) => (
              <li key={i} className="flex items-center gap-3 p-4">
                <span className="relative shrink-0"><OptimizedImage src={item.image} alt="" widths={[128]} sizes="64px" fit="cover" placeholder={false} className="aspect-square h-16 w-16 overflow-hidden rounded-xl border border-border bg-photo" /><span className="absolute -right-2 -top-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-[#121826] px-1 text-xs font-bold text-white ring-2 ring-white">{fmt.number(item.quantity)}</span></span>
                <div className="min-w-0 flex-1 text-[15px]">
                  <p className="line-clamp-2 font-medium">{item.productName}</p>
                  {item.variant && <p className="text-sm text-muted-foreground">{item.variant}</p>}
                  <p className="text-sm text-muted-foreground tabular-nums">{fmt.number(item.quantity)} × {fmt.price(item.price)}</p>
                </div>
                <p className="shrink-0 font-semibold tabular-nums">{fmt.price(item.price * item.quantity)}</p>
              </li>
            ))}
          </ul>
        </section>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <section className="surface rounded-2xl p-5 text-[15px]" aria-labelledby="oc-delivery">
            <h2 id="oc-delivery" className="!text-base">{t('thanks.delivery')}</h2>
            <p className="mt-2 font-medium">{order.customerName}</p>
            <p className="text-muted-foreground">{order.customerPhone}</p>
            {/* The whole address the customer typed, in the order they typed
                it: street, then thana, then district. Leaving the thana out
                made the line look like we had lost half of it — and it is the
                half the courier sorts on. */}
            <p className="text-muted-foreground">
              {[order.address, order.area ? areaLabelEn(order.area) : '', districtLabelEn(order.district)].filter(Boolean).join(', ')}
            </p>
          </section>
          <section className="surface rounded-2xl bg-[#F6F7F9] p-5" aria-labelledby="oc-payment">
            <h2 id="oc-payment" className="!text-base">{t('track.paymentSummary')}</h2>
            <dl className="mt-2 space-y-1.5 text-[15px]">
              <div className="flex justify-between"><dt className="text-muted-foreground">{t('track.subtotal')}</dt><dd className="tabular-nums">{fmt.price(order.subtotal)}</dd></div>
              {(order.discount ?? 0) > 0 && <div className="flex justify-between text-success"><dt>{t('track.discount')}</dt><dd className="tabular-nums">−{fmt.price(order.discount!)}</dd></div>}
              <div className="flex justify-between"><dt className="text-muted-foreground">{t('track.delivery')}</dt><dd className="tabular-nums">{order.delivery === 0 ? t('track.free') : fmt.price(order.delivery)}</dd></div>
              <div className="flex justify-between border-t border-border pt-2 text-lg font-bold"><dt>{t('track.total')}</dt><dd className="tabular-nums">{fmt.price(order.total)}</dd></div>
              <div className="flex justify-between text-muted-foreground"><dt>{t('checkout.paymentMethod')}</dt><dd><PaymentMethodName method={order.payment} label={paymentLabel} /></dd></div>
            </dl>
          </section>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {failed ? (
            <>
              <Button asChild size="lg" variant="outline"><Link to="/contact">{t('pay.contact')}</Link></Button>
              <Button asChild size="lg"><Link to="/shop">{t('pay.retry')}<ArrowRight aria-hidden="true" /></Link></Button>
            </>
          ) : (
            <>
              <Button asChild size="lg" variant="outline"><Link to={trackLink}><PackageSearch aria-hidden="true" />{t('support.track')}</Link></Button>
              <Button asChild size="lg"><Link to="/shop">{t('cart.continueShopping')}<ArrowRight aria-hidden="true" /></Link></Button>
            </>
          )}
        </div>
        </div>
        <aside className="hidden bg-[#F6F7F9] p-8 lg:block" aria-hidden="true">
          <p className="text-sm font-semibold tracking-tight text-[#121826]">{t('thanks.details')}</p>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t(`zone.${zone}.time`)}</p>
          <p className="mt-6 text-3xl font-bold tabular-nums text-[#121826]">{fmt.price(order.total)}</p>
          <p className="mt-1 text-sm text-muted-foreground"><PaymentMethodName method={order.payment} label={paymentLabel} /></p>
        </aside>
      </div></div>
    </>
  );
}
