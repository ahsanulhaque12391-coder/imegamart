import { useEffect } from 'react';
import { paymentMethodLabel } from '@/lib/paymentMethods';
import { PaymentMethodName } from '@/components/payment/PaymentLogo';
import { useLocation, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { CheckCircle, Copy, ArrowRight, PackageSearch } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import OptimizedImage from '@/components/ui/optimized-image';
import StatusNotice from '@/components/common/StatusNotice';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import confetti from '@/lib/confetti';

interface OrderDetails {
  orderId: string;
  customerName: string;
  customerPhone: string;
  district: string;
  address: string;
  items: { productName: string; quantity: number; price: number; variant?: string; image?: string }[];
  subtotal: number;
  delivery: number;
  discount?: number;
  total: number;
  payment: string;
}

/** Amounts shown here are the ones returned by orders.php for this order. */
export default function OrderConfirmation() {
  const location = useLocation();
  const order = location.state as OrderDetails | null;
  const { t } = useI18n();
  const fmt = useFormat();

  useEffect(() => {
    if (order && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) confetti();
  }, [order]);

  if (!order) {
    return (
      <div className="container">
        <StatusNotice title="কোনো অর্ডার পাওয়া যায়নি" description="অর্ডারের অবস্থা দেখতে অর্ডার ট্র্যাক পেজ ব্যবহার করুন।"
          action={<><Button asChild><Link to="/track-order">{t('support.track')}</Link></Button><Button asChild variant="outline"><Link to="/shop">{t('cart.startShopping')}</Link></Button></>} />
      </div>
    );
  }

  const paymentLabel = paymentMethodLabel(order.payment, t('checkout.cod'));
  const copyId = async () => {
    try { await navigator.clipboard.writeText(order.orderId); toast.success('অর্ডার আইডি কপি হয়েছে'); } catch { /* ID remains visible */ }
  };

  return (
    <>
      <Helmet>
        <title>অর্ডার সফল | I Mega Mart</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="container max-w-2xl py-8 md:py-12">
        <div className="text-center" role="status">
          <CheckCircle className="mx-auto h-14 w-14 text-success" aria-hidden="true" />
          <h1 className="mt-3">অর্ডার সফল হয়েছে</h1>
          <p className="mx-auto mt-2 max-w-md text-base text-muted-foreground">ধন্যবাদ, {order.customerName}। অর্ডার নিশ্চিত করতে আমরা শীঘ্রই {order.customerPhone} নম্বরে যোগাযোগ করবো।</p>
        </div>

        <div className="surface mt-6 flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <p className="text-sm text-muted-foreground">{t('track.orderId')}</p>
            <p className="font-mono text-xl font-bold tracking-wide">{order.orderId}</p>
          </div>
          <Button variant="outline" onClick={() => void copyId()}><Copy aria-hidden="true" />কপি করুন</Button>
        </div>

        <section className="surface mt-4 overflow-hidden" aria-labelledby="oc-items">
          <h2 id="oc-items" className="!mb-0 border-b border-border px-4 py-3 !text-base">{t('track.orderedItems')}</h2>
          <ul className="divide-y divide-border">
            {order.items.map((item, i) => (
              <li key={i} className="flex items-center gap-3 p-4">
                <OptimizedImage src={item.image} alt="" widths={[128]} sizes="64px" fit="contain" placeholder={false} className="h-16 w-16 shrink-0 rounded-md border border-border bg-white" />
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
          <section className="surface p-4 text-[15px]" aria-labelledby="oc-delivery">
            <h2 id="oc-delivery" className="!text-base">ডেলিভারি ঠিকানা</h2>
            <p className="mt-2 font-medium">{order.customerName}</p>
            <p className="text-muted-foreground">{order.customerPhone}</p>
            <p className="text-muted-foreground">{order.address}, {order.district}</p>
          </section>
          <section className="surface p-4" aria-labelledby="oc-payment">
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
          <Button asChild size="lg" variant="outline"><Link to={`/track-order?oid=${encodeURIComponent(order.orderId)}`}><PackageSearch aria-hidden="true" />{t('support.track')}</Link></Button>
          <Button asChild size="lg"><Link to="/shop">{t('cart.continueShopping')}<ArrowRight aria-hidden="true" /></Link></Button>
        </div>
      </div>
    </>
  );
}
