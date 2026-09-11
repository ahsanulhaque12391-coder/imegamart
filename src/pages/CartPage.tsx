import { Link, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import BackButton from '@/components/ui/back-button';
import { Trash2, Minus, Plus, ShoppingBag, ChevronRight, ArrowRight } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { Button } from '@/components/ui/button';
import { useState, useEffect, useRef } from 'react';
import { trackViewCart, trackRemoveFromCart, toGA4Item } from '@/lib/pixelEvents';
import { trackBeginCheckoutClick } from '@/lib/funnelTracking';
import { useI18n } from '@/lib/i18n';
import StockCounter from '@/components/conversion/StockCounter';

export default function CartPage() {
  const navigate = useNavigate();
  const { items, removeFromCart, updateQuantity, subtotal, couponDiscount, appliedCoupon, applyCoupon, removeCoupon, itemCount } = useCart();
  const [couponCode, setCouponCode] = useState('');
  const [couponError, setCouponError] = useState('');
  const trackedView = useRef(false);
  const { t } = useI18n();

  const goToCheckout = () => {
    trackBeginCheckoutClick('cart_page', subtotal, itemCount);
    navigate('/checkout');
  };

  useEffect(() => {
    if (items.length > 0 && !trackedView.current) {
      const ga4Items = items.map(i => toGA4Item({ id: i.product.id, name: i.product.name, price: i.product.price, category: i.product.category }, i.quantity));
      trackViewCart(ga4Items, subtotal);
      trackedView.current = true;
    }
  }, [items, subtotal]);

  const handleApplyCoupon = async () => {
    const error = await applyCoupon(couponCode);
    if (error) setCouponError(error);
    else { setCouponError(''); setCouponCode(''); }
  };

  if (items.length === 0) {
    return (
      <>
        <Helmet>
          <title>{`${t('nav.cart')} | I Mega Mart`}</title>
          <meta name="robots" content="noindex, nofollow" />
        </Helmet>
        <main className="container py-24 text-center">
          <div className="w-24 h-24 rounded-full bg-secondary/30 flex items-center justify-center mx-auto mb-6">
            <ShoppingBag className="w-10 h-10 text-muted-foreground/25" />
          </div>
          <h1 className="text-2xl font-heading font-bold mb-2">{t('cart.empty')}</h1>
          <p className="text-sm text-muted-foreground/60 mb-8">{t('cart.emptyDesc')}</p>
          <Link to="/shop"><Button size="lg">{t('cart.startShopping')}</Button></Link>
        </main>
      </>
    );
  }

  return (
    <>
      <Helmet>
        <title>{`${t('nav.cart')} (${itemCount}) | I Mega Mart`}</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <main className="container py-5 md:py-8">
        {/* Breadcrumb */}
        <nav className="flex items-center gap-1.5 text-xs text-muted-foreground/60 mb-6 md:mb-8">
          <BackButton className="md:hidden mr-1" fallback="/" />
          <Link to="/" className="hover:text-primary transition-colors duration-500 hidden md:inline">{t('nav.home')}</Link>
          <ChevronRight className="w-3 h-3 hidden md:inline" />
          <span className="text-foreground font-medium">{t('nav.cart')}</span>
        </nav>

        <div className="grid lg:grid-cols-3 gap-8 md:gap-10">
          {/* Items */}
          <div className="lg:col-span-2 space-y-4">
            <h1 className="text-xl md:text-2xl font-heading font-bold mb-4 tracking-tight">{t('nav.cart')} ({t('cart.items', { count: itemCount })})</h1>
            {items.map((item, idx) => (
              <div key={`${item.product.id}-${item.selectedVariant?.size || ''}-${item.selectedVariant?.color || ''}-${idx}`} className="flex gap-4 bg-card rounded-3xl p-4 md:p-5 shadow-[0_2px_12px_-4px_hsl(0_0%_0%/0.04)] transition-all duration-500 hover:shadow-[0_8px_30px_-8px_hsl(0_0%_0%/0.08)]">
                <Link to={`/product/${item.product.slug}`} className="shrink-0">
                  <img src={item.product.images[0]} alt={item.product.name} className="w-20 h-20 md:w-24 md:h-24 rounded-2xl object-cover" />
                </Link>
                <div className="flex-1 min-w-0">
                  <Link to={`/product/${item.product.slug}`} className="text-sm font-medium hover:text-primary transition-colors duration-500 line-clamp-2">{item.product.name}</Link>
                  {item.selectedVariant?.size && <p className="text-[11px] text-muted-foreground/50 mt-0.5">{t('cart.size')}: {item.selectedVariant.size}</p>}
                  {item.selectedVariant?.color && <p className="text-[11px] text-muted-foreground/50">{item.selectedVariant.color}</p>}
                  <p className="text-base font-bold mt-2">৳{item.product.price.toLocaleString()}</p>
                  <StockCounter stock={item.product.stock} compact className="mt-1" />
                  <div className="flex items-center justify-between mt-3">
                    <div className="flex items-center gap-0 border border-border/20 rounded-full overflow-hidden">
                      <button onClick={() => updateQuantity(item.product.id, item.quantity - 1, item.selectedVariant)} className="px-3 py-2 hover:bg-secondary/50 transition-all duration-500"><Minus className="w-3 h-3" /></button>
                      <span className="px-4 py-2 text-xs font-bold min-w-[40px] text-center">{item.quantity}</span>
                      <button onClick={() => updateQuantity(item.product.id, item.quantity + 1, item.selectedVariant)} className="px-3 py-2 hover:bg-secondary/50 transition-all duration-500"><Plus className="w-3 h-3" /></button>
                    </div>
                    <button onClick={() => { trackRemoveFromCart({ id: item.product.id, name: item.product.name, price: item.product.price, category: item.product.category }, item.quantity); removeFromCart(item.product.id, item.selectedVariant); }} className="p-2.5 rounded-full text-muted-foreground/40 hover:text-destructive hover:bg-destructive/5 transition-all duration-500"><Trash2 className="w-4 h-4" /></button>
                  </div>
                </div>
                <div className="text-right shrink-0 hidden md:block">
                  <p className="text-base font-bold">৳{(item.product.price * item.quantity).toLocaleString()}</p>
                </div>
              </div>
            ))}
            <Link to="/shop" className="text-sm text-muted-foreground/50 hover:text-primary transition-colors duration-500 inline-block mt-3">{t('cart.continueShopping')}</Link>
          </div>

          {/* Order Summary */}
          <div className="lg:sticky lg:top-24 h-fit">
            <div className="bg-card rounded-3xl p-6 md:p-7 shadow-[0_2px_12px_-4px_hsl(0_0%_0%/0.04)]">
              <h2 className="font-heading font-bold text-lg mb-5">{t('cart.orderSummary')}</h2>
              
              {/* Coupon */}
              <div className="mb-5">
                {appliedCoupon ? (
                  <div className="flex items-center justify-between bg-success/6 rounded-2xl px-4 py-3">
                    <span className="text-sm text-success font-medium">✅ {appliedCoupon.code}</span>
                    <button onClick={removeCoupon} className="text-xs text-destructive hover:underline">{t('cart.removeCoupon')}</button>
                  </div>
                ) : (
                  <div className="flex gap-2.5">
                    <input value={couponCode} onChange={e => { setCouponCode(e.target.value); setCouponError(''); }} placeholder={t('cart.couponPlaceholder')}
                      className="flex-1 px-4 py-3 text-sm border border-border/20 rounded-full bg-secondary/20 focus:outline-none focus:ring-2 focus:ring-primary/10 transition-all duration-500" />
                    <Button variant="outline" size="sm" onClick={handleApplyCoupon} disabled={!couponCode}>{t('cart.applyCoupon')}</Button>
                  </div>
                )}
                {couponError && <p className="text-xs text-destructive mt-1.5">{couponError}</p>}
              </div>
              
              {/* Totals */}
              <div className="space-y-3 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground/60">{t('cart.subtotal')}</span><span>৳{subtotal.toLocaleString()}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground/60">{t('cart.deliveryCharge')}</span><span className="text-muted-foreground/60">{t('cart.atCheckout')}</span></div>
                {couponDiscount > 0 && (
                  <div className="flex justify-between text-success"><span>{t('cart.discount')}</span><span>-৳{couponDiscount.toLocaleString()}</span></div>
                )}
                <div className="border-t border-border/10 pt-3 flex justify-between font-heading font-bold text-lg">
                  <span>{t('cart.total')}</span><span className="text-primary">৳{(subtotal - couponDiscount).toLocaleString()}</span>
                </div>
              </div>
              <Button className="w-full mt-6 h-13 text-base gap-2" size="lg" onClick={goToCheckout}>
                {t('cart.placeOrder')} <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </div>
      </main>

    </>
  );
}
