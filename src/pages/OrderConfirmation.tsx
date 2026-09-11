import { useLocation, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { CheckCircle, Package, MapPin, Phone, User, CreditCard, ShoppingBag, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import confetti from '@/lib/confetti';
import { useEffect } from 'react';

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

export default function OrderConfirmation() {
  const location = useLocation();
  const order = location.state as OrderDetails | null;
  const { t } = useI18n();

  useEffect(() => {
    confetti();
  }, []);

  if (!order) {
    return (
      <main className="container py-24 text-center">
        <div className="w-24 h-24 rounded-full bg-secondary/30 flex items-center justify-center mx-auto mb-6">
          <ShoppingBag className="w-10 h-10 text-muted-foreground/25" />
        </div>
        <h1 className="text-2xl font-heading font-bold mb-3">কোনো অর্ডার পাওয়া যায়নি</h1>
        <Link to="/shop"><Button size="lg">শপিং করুন</Button></Link>
      </main>
    );
  }

  const paymentLabel = order.payment === 'cod' ? 'ক্যাশ অন ডেলিভারি' : order.payment === 'bkash' ? 'bKash' : 'Nagad';

  return (
    <>
      <Helmet>
        <title>অর্ডার সফল! | I Mega Mart</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <main className="container max-w-2xl py-8 md:py-14 px-4">
        {/* Success Header */}
        <div className="text-center mb-10 md:mb-14">
          <div className="w-24 h-24 rounded-full bg-success/8 flex items-center justify-center mx-auto mb-6">
            <CheckCircle className="w-12 h-12 text-success" />
          </div>
          <h1 className="text-3xl md:text-4xl font-heading font-bold text-foreground mb-3 tracking-tight">
            অর্ডার সফল হয়েছে!
          </h1>
          <p className="text-sm text-muted-foreground/60 max-w-md mx-auto">
            ধন্যবাদ আপনার অর্ডারের জন্য। আমরা শীঘ্রই আপনার সাথে যোগাযোগ করবো।
          </p>
        </div>

        {/* Order ID */}
        <div className="bg-primary/4 rounded-3xl p-6 md:p-8 text-center mb-8">
          <p className="text-[10px] text-muted-foreground/50 uppercase tracking-[0.2em] mb-2">অর্ডার আইডি</p>
          <p className="text-3xl font-mono font-bold text-primary tracking-widest">{order.orderId}</p>
        </div>

        {/* Order Items */}
        <div className="bg-card rounded-3xl overflow-hidden mb-8 shadow-[0_2px_12px_-4px_hsl(0_0%_0%/0.04)]">
          <div className="bg-secondary/20 px-6 py-4">
            <h2 className="font-heading font-bold text-sm flex items-center gap-2.5">
              <Package className="w-4 h-4 text-primary" /> অর্ডারকৃত পণ্য
            </h2>
          </div>
          <div className="divide-y divide-border/10">
            {order.items.map((item, i) => (
              <div key={i} className="flex items-center gap-4 p-5 md:p-6">
                {item.image && (
                  <img src={item.image} alt={item.productName} className="w-16 h-16 rounded-2xl object-cover" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium line-clamp-1">{item.productName}</p>
                  {item.variant && <p className="text-[11px] text-muted-foreground/50 mt-0.5">{item.variant}</p>}
                  <p className="text-[11px] text-muted-foreground/50">পরিমাণ: {item.quantity}</p>
                </div>
                <p className="text-sm font-bold shrink-0">৳{(item.price * item.quantity).toLocaleString()}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Delivery & Payment */}
        <div className="grid md:grid-cols-2 gap-5 mb-10">
          <div className="bg-card rounded-3xl p-6 space-y-4 shadow-[0_2px_12px_-4px_hsl(0_0%_0%/0.04)]">
            <h3 className="font-heading font-bold text-sm text-muted-foreground/60 uppercase tracking-[0.1em]">ডেলিভারি তথ্য</h3>
            <div className="flex items-start gap-3 text-sm">
              <User className="w-4 h-4 text-muted-foreground/40 shrink-0 mt-0.5" />
              <span>{order.customerName}</span>
            </div>
            <div className="flex items-start gap-3 text-sm">
              <Phone className="w-4 h-4 text-muted-foreground/40 shrink-0 mt-0.5" />
              <span>{order.customerPhone}</span>
            </div>
            <div className="flex items-start gap-3 text-sm">
              <MapPin className="w-4 h-4 text-muted-foreground/40 shrink-0 mt-0.5" />
              <span>{order.address}, {order.district}</span>
            </div>
          </div>
          <div className="bg-card rounded-3xl p-6 shadow-[0_2px_12px_-4px_hsl(0_0%_0%/0.04)]">
            <h3 className="font-heading font-bold text-sm mb-4 text-muted-foreground/60 uppercase tracking-[0.1em]">পেমেন্ট সারাংশ</h3>
            <div className="space-y-2.5 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground/60">সাবটোটাল</span><span>৳{order.subtotal.toLocaleString()}</span></div>
              {(order.discount ?? 0) > 0 && (
                <div className="flex justify-between text-success"><span>ডিসকাউন্ট</span><span>-৳{order.discount!.toLocaleString()}</span></div>
              )}
              <div className="flex justify-between"><span className="text-muted-foreground/60">ডেলিভারি</span><span>{order.delivery === 0 ? 'ফ্রি!' : `৳${order.delivery}`}</span></div>
              <div className="flex justify-between font-bold text-lg border-t border-border/10 pt-3">
                <span>মোট</span><span className="text-primary">৳{order.total.toLocaleString()}</span>
              </div>
              <div className="flex items-center gap-2.5 mt-3 pt-3 border-t border-border/10">
                <CreditCard className="w-4 h-4 text-muted-foreground/40" />
                <span className="text-sm">{paymentLabel}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-col sm:flex-row gap-3">
          <Link to={`/track-order?oid=${order.orderId}`} className="flex-1">
            <Button variant="outline" className="w-full h-13 gap-2" size="lg">
              <Package className="w-4 h-4" /> অর্ডার ট্র্যাক করুন
            </Button>
          </Link>
          <Link to="/shop" className="flex-1">
            <Button className="w-full h-13 gap-2" size="lg">
              শপিং চালিয়ে যান <ArrowRight className="w-4 h-4" />
            </Button>
          </Link>
        </div>
      </main>
    </>
  );
}
