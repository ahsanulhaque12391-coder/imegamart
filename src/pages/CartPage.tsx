import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { ShoppingBag, ArrowRight, Loader2, X, Tag, Banknote } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { Button } from '@/components/ui/button';
import OptimizedImage from '@/components/ui/optimized-image';
import QuantityStepper from '@/components/common/QuantityStepper';
import StatusNotice from '@/components/common/StatusNotice';
import { FieldError } from '@/components/checkout/CheckoutFields';
import { trackViewCart, toGA4Item } from '@/lib/pixelEvents';
import { trackBeginCheckoutClick } from '@/lib/funnelTracking';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';

export default function CartPage() {
  const navigate = useNavigate();
  const { items, removeFromCart, updateQuantity, subtotal, couponDiscount, appliedCoupon, applyCoupon, removeCoupon, itemCount, maxQuantity } = useCart();
  const [couponCode, setCouponCode] = useState('');
  const [couponError, setCouponError] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponOpen, setCouponOpen] = useState(false);
  const trackedView = useRef(false);
  const { t } = useI18n();
  const fmt = useFormat();

  useEffect(() => {
    if (items.length > 0 && !trackedView.current) {
      trackViewCart(items.map((i) => toGA4Item({ id: i.product.id, name: i.product.name, price: i.product.price, category: i.product.category }, i.quantity)), subtotal);
      trackedView.current = true;
    }
  }, [items, subtotal]);

  const goToCheckout = () => {
    trackBeginCheckoutClick('cart_page', subtotal, itemCount);
    navigate('/checkout');
  };

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponCode.trim() || couponBusy) return;
    setCouponBusy(true);
    const error = await applyCoupon(couponCode);
    setCouponBusy(false);
    if (error) setCouponError(error);
    else { setCouponError(''); setCouponCode(''); }
  };

  const head = (
    <Helmet>
      <title>{`${t('nav.cart')}${itemCount ? ` (${itemCount})` : ''} | I Mega Mart`}</title>
      <meta name="robots" content="noindex, nofollow" />
    </Helmet>
  );

  if (items.length === 0) {
    return (
      <>
        {head}
        <div className="container">
          <h1 className="sr-only">{t('cart.title')}</h1>
          <StatusNotice
            title={t('cart.empty')}
            description={t('cart.emptyDesc')}
            action={<Button asChild size="lg"><Link to="/shop"><ShoppingBag aria-hidden="true" />{t('cart.startShopping')}</Link></Button>}
          />
        </div>
      </>
    );
  }

  return (
    <>
      {head}
      <div className="container py-4 md:py-8">
        <h1 className="mb-5">{t('cart.title')} <span className="text-lg font-medium text-muted-foreground">({t('cart.items', { count: fmt.number(itemCount) })})</span></h1>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-10">
          <section aria-label={t('cart.title')}>
            <ul className="divide-y divide-border border-y border-border">
              {items.map((item, idx) => {
                const variantText = [
                  item.selectedVariant?.size ? `${t('cart.size')}: ${item.selectedVariant.size}` : '',
                  item.selectedVariant?.color ? `${t('cart.color')}: ${item.selectedVariant.color}` : '',
                ].filter(Boolean).join(' · ');
                return (
                  <li key={`${item.product.id}-${item.selectedVariant?.size || ''}-${item.selectedVariant?.color || ''}-${idx}`} className="flex gap-3 py-4 sm:gap-4 md:py-5">
                    <Link to={`/product/${item.product.slug}`} className="shrink-0" tabIndex={-1} aria-hidden="true">
                      <OptimizedImage src={item.product.images[0]} alt="" widths={[160, 240]} sizes="(min-width: 768px) 96px, 80px" fit="cover" placeholder={false} className="aspect-square h-20 w-20 overflow-hidden rounded-[8px] bg-photo sm:h-24 sm:w-24" />
                    </Link>
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex items-start justify-between gap-3">
                        <Link to={`/product/${item.product.slug}`} className="line-clamp-2 min-h-6 text-[15px] leading-snug hover:text-brand-ink md:text-base">{item.product.name}</Link>
                        <span className="hidden shrink-0 text-base font-semibold tabular-nums sm:block">{fmt.price(item.product.price * item.quantity)}</span>
                      </div>
                      {variantText && <p className="text-sm text-muted-foreground">{variantText}</p>}
                      <p className="text-sm text-muted-foreground tabular-nums">{fmt.price(item.product.price)} {t('cart.each')}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                        <QuantityStepper
                          value={item.quantity}
                          max={maxQuantity(item)}
                          min={1}
                          label={`${t('product.quantity')}: ${item.product.name}`}
                          onChange={(q) => updateQuantity(item.product.id, q, item.selectedVariant)}
                        />
                        <button
                          type="button"
                          onClick={() => removeFromCart(item.product.id, item.selectedVariant)}
                          aria-label={t('cart.remove', { name: item.product.name })}
                          className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline underline-offset-4 transition-colors hover:text-destructive"
                        >
                          {t('cart.removeShort')}
                        </button>
                      </div>
                      <span className="mt-1 text-base font-semibold tabular-nums sm:hidden">{fmt.price(item.product.price * item.quantity)}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
            <Link to="/shop" className="mt-4 inline-flex min-h-11 items-center text-[15px] font-medium text-foreground underline underline-offset-4 hover:text-brand-ink">
              {t('cart.continueShopping')}
            </Link>
          </section>

          <aside className="lg:sticky lg:top-24 lg:self-start" aria-labelledby="cart-summary">
            <div className="rounded-card border border-border bg-card p-5 md:p-6">
              <h2 id="cart-summary" className="mb-4 text-lg font-semibold">{t('cart.orderSummary')}</h2>

              {appliedCoupon ? (
                <div className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-success/40 bg-success/5 px-3 py-2">
                  <span className="text-[15px] font-medium text-success">{t('cart.couponApplied', { code: appliedCoupon.code })}</span>
                  <button type="button" onClick={removeCoupon} className="inline-flex h-10 items-center gap-1 rounded-md px-2 text-sm font-medium text-foreground hover:bg-background">
                    <X className="h-4 w-4" aria-hidden="true" />{t('cart.removeCoupon')}
                  </button>
                </div>
              ) : !couponOpen ? (
                <button type="button" onClick={() => setCouponOpen(true)} className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">
                  <Tag className="h-4 w-4" aria-hidden="true" />{t('cart.haveCoupon')}
                </button>
              ) : (
                <form onSubmit={handleApplyCoupon} className="mb-4" noValidate>
                  <label htmlFor="cart-coupon" className="field-label">{t('cart.couponLabel')}</label>
                  <div className="flex gap-2">
                    <input
                      id="cart-coupon" value={couponCode} autoComplete="off" autoCapitalize="characters" spellCheck={false}
                      onChange={(e) => { setCouponCode(e.target.value); setCouponError(''); }}
                      placeholder={t('cart.couponPlaceholder')}
                      aria-invalid={couponError ? true : undefined}
                      aria-describedby={couponError ? 'cart-coupon-error' : undefined}
                      className="field-control min-h-11 flex-1 uppercase"
                      autoFocus
                    />
                    <Button type="submit" variant="outline" disabled={!couponCode.trim() || couponBusy} className="shrink-0">
                      {couponBusy && <Loader2 className="animate-spin" aria-hidden="true" />}{t('cart.applyCoupon')}
                    </Button>
                  </div>
                  <div aria-live="polite"><FieldError id="cart-coupon-error" message={couponError} /></div>
                </form>
              )}

              <dl className="space-y-2 border-t border-border pt-4 text-[15px]">
                <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{t('cart.subtotal')}</dt><dd className="font-medium tabular-nums">{fmt.price(subtotal)}</dd></div>
                {couponDiscount > 0 && <div className="flex justify-between gap-4 text-success"><dt>{t('cart.discount')}</dt><dd className="font-medium tabular-nums">−{fmt.price(couponDiscount)}</dd></div>}
                <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{t('cart.deliveryCharge')}</dt><dd className="text-muted-foreground">{t('cart.atCheckout')}</dd></div>
                <div className="flex items-baseline justify-between gap-4 border-t border-border pt-3">
                  <dt className="font-semibold">{t('cart.totalExclDelivery')}</dt>
                  <dd className="text-2xl font-bold tabular-nums">{fmt.price(Math.max(0, subtotal - couponDiscount))}</dd>
                </div>
              </dl>
              <p className="mt-3 text-sm text-muted-foreground">{t('cart.deliveryNote')}</p>
              {appliedCoupon && <p className="mt-1 text-sm text-muted-foreground">{t('cart.couponFinal')}</p>}

              <Button size="lg" className="mt-5 h-12 w-full rounded-full text-base" onClick={goToCheckout}>
                {t('cart.placeOrder')}<ArrowRight aria-hidden="true" />
              </Button>
              <p className="mt-3 flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
                <Banknote className="h-4 w-4" aria-hidden="true" />{t('cart.trustLine')}
              </p>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}
