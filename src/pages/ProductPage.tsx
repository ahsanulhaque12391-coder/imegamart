import { useMemo, useState, useEffect, useRef, lazy, Suspense } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { toast } from 'sonner';
import { ChevronRight, ShoppingCart, Truck, CreditCard, RotateCcw, AlertCircle, Check, MessageCircle, Clock, Eye } from 'lucide-react';
import { useProduct, useProducts } from '@/hooks/useProducts';
import { useProductReviews } from '@/hooks/useReviewSummary';
import { useProductPresence } from '@/hooks/useProductPresence';

// Loaded only for products whose admin ticked 'checkout form on product page'.
const CheckoutPage = lazy(() => import('@/pages/CheckoutPage'));
import { useDeliveryCharges, usePaymentGateways, availablePaymentMethods, useContactInfo } from '@/hooks/useSettings';
import { useSiteSettings } from '@/lib/siteSettings';
import { paymentMethodLabel } from '@/lib/paymentMethods';
import { PaymentMethodName } from '@/components/payment/PaymentLogo';
import { useCart } from '@/contexts/CartContext';
import ProductCard from '@/components/product/ProductCard';
import ProductMediaGallery from '@/components/product/ProductMediaGallery';
import ReviewForm from '@/components/product/ReviewForm';
import { setBuyNowItem } from '@/lib/buyNowItem';
import Price from '@/components/common/Price';
import RatingInline from '@/components/common/RatingInline';
import QuantityStepper from '@/components/common/QuantityStepper';
import Countdown from '@/components/common/Countdown';
import StatusNotice from '@/components/common/StatusNotice';
import ProductRow from '@/components/home/ProductRow';
import { Button } from '@/components/ui/button';
import { ProductJsonLd, BreadcrumbJsonLd, FaqJsonLd } from '@/components/seo/JsonLd';
import { trackViewContent, trackAddToCart, trackContact } from '@/lib/pixelEvents';
import { trackBeginCheckoutClick } from '@/lib/funnelTracking';
import { flyToCart } from '@/lib/flyToCart';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { cn } from '@/lib/utils';
import { resolveWhatsAppNumber, whatsappLink, productOrderMessage } from '@/lib/whatsapp';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@/components/ui/accordion';
import type { Review } from '@/types';

function ProductSkeleton() {
  return (
    <div className="container py-6 md:py-8" aria-hidden="true">
      <div className="grid gap-6 md:grid-cols-2 md:gap-10">
        <div className="skeleton aspect-[4/5] rounded-xl" />
        <div className="space-y-4">
          <div className="skeleton h-5 w-28" />
          <div className="skeleton h-8 w-4/5" />
          <div className="skeleton h-8 w-40" />
          <div className="skeleton h-12 w-full" />
          <div className="skeleton h-32 w-full" />
        </div>
      </div>
    </div>
  );
}

export default function ProductPage() {
  const { slug } = useParams<{ slug: string }>();
  const { data: product, isLoading, isError, refetch } = useProduct(slug || '');
  const { data: allProducts = [] } = useProducts();
  const { reviews, summary, isLoading: reviewsLoading } = useProductReviews(product?.id);
  const { data: delivery } = useDeliveryCharges();
  const { data: gateways, isSuccess: gatewaysLoaded } = usePaymentGateways();
  const siteSettings = useSiteSettings();
  const { addToCart } = useCart();
  const { t } = useI18n();
  const fmt = useFormat();
  const [quantity, setQuantity] = useState(1);
  const [selectedSize, setSelectedSize] = useState<string>();
  const [selectedColor, setSelectedColor] = useState<string>();
  const [optionError, setOptionError] = useState('');
  const navigate = useNavigate();
  const { data: contactInfo } = useContactInfo();
  const { others: viewersNow, today: viewedToday } = useProductPresence(product?.id);
  // The embedded checkout exists from page load but only counts as 'checkout
  // started' (tracking) once the customer actually pressed Buy Now.
  const [checkoutArmed, setCheckoutArmed] = useState(false);
  const optionsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuantity(1); setSelectedSize(undefined); setSelectedColor(undefined); setOptionError('');
  }, [slug]);

  useEffect(() => {
    if (product) trackViewContent({ id: product.id, name: product.name, price: product.price, category: product.category });
  }, [product]);

  const variants = useMemo(() => product?.variants ?? [], [product]);
  const sizes = useMemo(() => [...new Set(variants.map((v) => v.size).filter(Boolean) as string[])], [variants]);
  const colors = useMemo(() => variants.filter((v) => v.color).reduce((acc, v) => {
    if (v.color && !acc.find((a) => a.color === v.color)) acc.push({ color: v.color, hex: v.colorHex || '#d1d5db' });
    return acc;
  }, [] as { color: string; hex: string }[]), [variants]);

  // A single available option needs no decision from the customer — preselect it.
  useEffect(() => {
    if (sizes.length === 1) setSelectedSize(sizes[0]);
    if (colors.length === 1) setSelectedColor(colors[0].color);
  }, [slug, sizes, colors]);

  const variantImages = useMemo(() => {
    if (!selectedColor) return undefined;
    const imgs = variants.filter((v) => v.color === selectedColor).flatMap((v) => (v.images?.length ? v.images : v.image ? [v.image] : []));
    return imgs.length ? imgs : undefined;
  }, [selectedColor, variants]);

  const related = useMemo(
    () => (product ? allProducts.filter((p) => p.categorySlug === product.categorySlug && p.id !== product.id).slice(0, 8) : []),
    [product, allProducts],
  );

  const selectedVariant = variants.find((v) => (!selectedSize || v.size === selectedSize) && (!selectedColor || v.color === selectedColor));
  const hasSelection = Boolean(selectedSize || selectedColor);
  const availableStock = hasSelection && selectedVariant ? selectedVariant.stock : product?.stock ?? 0;
  // Pre-order is the shop deliberately selling something it does not have yet.
  // The CTA changes and the wait is stated up front — it is never presented as
  // ordinary stock, and order_lines.php applies the same exemption server-side.
  const preorder = availableStock <= 0 && Boolean(product?.allowPreorder);
  const outOfStock = availableStock <= 0 && !preorder;

  useEffect(() => {
    setQuantity((q) => (preorder ? Math.max(1, q) : Math.min(Math.max(1, q), Math.max(1, availableStock))));
  }, [availableStock]);

  if (isLoading) return <ProductSkeleton />;

  if (isError) {
    return (
      <div className="container">
        <StatusNotice tone="error" title={t('status.catalogTitle')} description={t('status.catalogDesc')}
          action={<Button onClick={() => void refetch()}>{t('common.retry')}</Button>} />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="container">
        <Helmet><title>{`${t('product.notFound')} | I Mega Mart`}</title><meta name="robots" content="noindex" /></Helmet>
        <StatusNotice title={t('product.notFound')} description={t('product.notFoundDesc')}
          action={<Button asChild><Link to="/shop">{t('product.backToShop')}</Link></Button>} />
      </div>
    );
  }

  const productUrl = `${SITE_ORIGIN}/product/${product.slug}`;
  const metaDescription = product.shortDescription || product.description.slice(0, 155);
  const variantLabel = [selectedSize, selectedColor].filter(Boolean).join('/') || undefined;
  const sizeAvailable = (s: string) => variants.some((v) => v.size === s && (!selectedColor || v.color === selectedColor) && v.stock > 0);
  const colorAvailable = (c: string) => variants.some((v) => v.color === c && (!selectedSize || v.size === selectedSize) && v.stock > 0);
  const specRows = [
    ...(product.specifications ?? []).map((s) => ({ k: s.key, v: s.value })),
    ...(product.attributes ?? []).map((a) => ({ k: a.name, v: a.value })),
    ...(product.weight ? [{ k: 'Weight', v: product.weight }] : []),
  ].filter((r, i, arr) => r.k && r.v && arr.findIndex((x) => x.k === r.k) === i);
  const methods = gatewaysLoaded ? availablePaymentMethods(gateways, siteSettings.payment) : [];

  const ensureOptions = () => {
    const missing = [sizes.length > 0 && !selectedSize ? t('product.size') : '', colors.length > 0 && !selectedColor ? t('product.color') : ''].filter(Boolean);
    if (missing.length === 0) return true;
    setOptionError(t('product.chooseOptions', { options: missing.join(' and ') }));
    optionsRef.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus();
    return false;
  };

  const handleAddToCart = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!ensureOptions()) return;
    const origin = e.currentTarget;
    if (!addToCart(product, quantity, { size: selectedSize, color: selectedColor })) {
      toast.error(t('toast.stockLimit'));
      return;
    }
    trackAddToCart({ id: product.id, name: product.name, price: product.price, category: product.category }, quantity, variantLabel);
    const galleryImg = document.querySelector<HTMLImageElement>('[data-product-gallery] img');
    flyToCart({ origin: galleryImg ?? origin, imageEl: galleryImg, imageUrl: product.images?.[0] });
    toast.success(t('toast.added'));
  };

  /**
   * The WhatsApp order link. Null when no usable number is configured — a dead
   * "Order on WhatsApp" button is worse than no button.
   */
  const whatsappNumber = resolveWhatsAppNumber(contactInfo, siteSettings.whatsappUrl);
  const whatsappOrderUrl = whatsappNumber
    ? whatsappLink(whatsappNumber, productOrderMessage({
      name: product.name,
      sku: product.sku,
      price: fmt.price(product.price),
      variant: variantLabel,
      url: `${SITE_ORIGIN}/product/${product.slug}`,
    }))
    : null;

  const faqs = product.faqs ?? [];
  const boxContents = product.boxContents ?? [];

  const handleBuyNow = () => {
    if (!ensureOptions()) return;
    trackAddToCart({ id: product.id, name: product.name, price: product.price, category: product.category }, quantity, variantLabel);
    trackBeginCheckoutClick('buy_now', product.price * quantity, quantity);
    // A route, not a modal: the checkout survives a reload, a back/forward and
    // the bKash round trip, and the funnel gets a real URL to measure.
    setBuyNowItem({ productId: product.id, quantity, size: selectedSize, color: selectedColor });
    if (product.inlineCheckout) {
      setCheckoutArmed(true);
      document.getElementById('pdp-checkout')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    navigate('/checkout?mode=buynow');
  };

  const availability = preorder
    ? { text: t('product.preorderAvailable'), cls: 'text-warning-foreground' }
    : outOfStock
    ? { text: t('product.outOfStock'), cls: 'text-destructive' }
    : availableStock <= 5
      ? { text: t('product.onlyLeft', { count: fmt.number(availableStock) }), cls: 'text-warning-foreground' }
      : { text: t('product.inStock'), cls: 'text-success' };

  // Facebook and Google need an absolute image URL; uploads are stored as site paths.
  const shareImage = product.images[0] ? new URL(product.images[0], SITE_ORIGIN).href : `${SITE_ORIGIN}/logo.png`;

  const optionBtn = 'inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-3.5 text-[15px] font-medium transition-colors disabled:cursor-not-allowed disabled:text-muted-foreground/60 disabled:line-through';

  return (
    <>
      <Helmet>
        <title>{`${product.name} | I Mega Mart`}</title>
        <meta name="description" content={metaDescription} />
        <link rel="canonical" href={productUrl} />
        <meta property="og:title" content={product.name} />
        <meta property="og:description" content={metaDescription} />
        <meta property="og:image" content={shareImage} />
        <meta property="og:url" content={productUrl} />
        <meta property="og:type" content="product" />
        <meta property="og:site_name" content="I Mega Mart" />
        <meta property="og:locale" content="en_US" />
        <meta property="product:price:amount" content={String(product.price)} />
        <meta property="product:price:currency" content="BDT" />
        <meta property="product:availability" content={product.stock > 0 ? 'in stock' : 'out of stock'} />
        <meta property="product:condition" content="new" />
        <meta property="product:retailer_item_id" content={String(product.id)} />
        {product.brand && <meta property="product:brand" content={product.brand} />}
        {product.category && <meta property="product:category" content={product.category} />}
        {product.sku && <meta property="product:retailer_part_no" content={product.sku} />}
        {product.originalPrice && product.originalPrice > product.price && <meta property="product:original_price:amount" content={String(product.originalPrice)} />}
        {product.originalPrice && product.originalPrice > product.price && <meta property="product:original_price:currency" content="BDT" />}
        {product.originalPrice && product.originalPrice > product.price && <meta property="product:sale_price:amount" content={String(product.price)} />}
        {product.originalPrice && product.originalPrice > product.price && <meta property="product:sale_price:currency" content="BDT" />}
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={product.name} />
        <meta name="twitter:description" content={metaDescription} />
        <meta name="twitter:image" content={shareImage} />
        <meta name="twitter:label1" content="Price" />
        <meta name="twitter:data1" content={`৳${product.price.toLocaleString('en-IN')}`} />
        <meta name="twitter:label2" content="Availability" />
        <meta name="twitter:data2" content={product.stock > 0 ? 'In Stock' : 'Out of Stock'} />
      </Helmet>
      <ProductJsonLd
        name={product.name} description={product.description} image={shareImage} price={product.price}
        sku={product.sku} brand={product.brand} rating={summary.average} reviewCount={summary.count}
        inStock={product.stock > 0} url={productUrl}
      />
      <BreadcrumbJsonLd items={[
        { name: t('nav.home'), url: SITE_ORIGIN },
        { name: t('nav.shop'), url: `${SITE_ORIGIN}/shop` },
        { name: product.category, url: `${SITE_ORIGIN}/shop?cat=${product.categorySlug}` },
        { name: product.name, url: productUrl },
      ]} />
      <FaqJsonLd faqs={faqs} />

      <div className="container py-4 md:py-6">
        <nav aria-label="Breadcrumb" className="mb-4 flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
          <Link to="/" className="tap-safe tap-safe-x inline-flex min-h-6 min-w-6 shrink-0 items-center justify-center hover:text-foreground">{t('nav.home')}</Link>
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          <Link to="/shop" className="tap-safe tap-safe-x inline-flex min-h-6 min-w-6 shrink-0 items-center justify-center hover:text-foreground">{t('nav.shop')}</Link>
          {product.category && (
            <>
              <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              <Link to={`/shop?cat=${encodeURIComponent(product.categorySlug)}`} className="tap-safe min-w-0 truncate leading-6 hover:text-foreground">{product.category}</Link>
            </>
          )}
        </nav>

        <div className="grid gap-6 md:grid-cols-2 md:gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,520px)] xl:gap-14">
          <div data-product-gallery className="md:sticky md:top-24 md:self-start">
            <ProductMediaGallery images={product.images} media={product.media} productName={product.name} eager variantImages={variantImages} />
          </div>

          <div className="flex min-w-0 flex-col gap-5">
            <div className="space-y-2">
              <h1 className="text-2xl leading-snug md:text-[1.75rem]">{product.name}</h1>
              {(product.brand || product.sku) && (
                <p className="text-[15px] text-muted-foreground">
                  {product.brand && <><span>{t('product.brand')}: </span><span className="font-medium text-foreground">{product.brand}</span></>}
                  {product.brand && product.sku && <span aria-hidden="true"> · </span>}
                  {product.sku && <><span>{t('product.sku')}: </span><span className="font-medium text-foreground">{product.sku}</span></>}
                </p>
              )}
              {summary.count > 0 ? (
                <a href="#reviews" className="inline-flex min-h-11 items-center rounded-lg hover:underline">
                  <RatingInline average={summary.average} count={summary.count} variant="full" />
                </a>
              ) : reviewsLoading ? (
                // Keep the rating row's height while reviews load, so the price and
                // buttons do not jump down when it appears (measured CLS 0.0148).
                <div className="min-h-11" aria-hidden="true" />
              ) : null}
            </div>

            <div className="space-y-2">
              <Price price={product.price} originalPrice={product.originalPrice} size="lg" />
              <p className={cn('text-[15px] font-medium', availability.cls)}>
                {availability.text}
                {(product.soldCount ?? 0) > 0 && <span className="ml-2 font-normal text-muted-foreground">· {t('product.soldCount', { count: fmt.number(product.soldCount ?? 0) })}</span>}
              </p>
              {/* Real concurrent viewers, excluding this one. Hidden at 0 —
                  there is no "1 person" floor and no invented number. */}
              {(viewersNow > 0 || viewedToday > 1) && (
                <p className="flex flex-wrap gap-1.5">
                  {viewersNow > 0 && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-sm font-medium text-success">
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      {t('product.viewingNow', { count: fmt.number(viewersNow) })}
                    </span>
                  )}
                  {viewedToday > 1 && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-1 text-sm font-medium text-foreground/80">
                      {t('product.viewedToday', { count: fmt.number(viewedToday) })}
                    </span>
                  )}
                </p>
              )}
              {product.shortDescription && <p className="text-base text-foreground/85">{product.shortDescription}</p>}
            </div>

            {product.isFlashSale && <Countdown endDate={product.flashSaleEndDate} label={t('product.offerEnds')} />}

            {(sizes.length > 0 || colors.length > 0) && (
              <div ref={optionsRef} className="space-y-4">
                {sizes.length > 0 && (
                  <fieldset>
                    <legend className="field-label">
                      {t('product.size')}{selectedSize && <span className="font-normal text-muted-foreground">: {selectedSize}</span>}
                    </legend>
                    <div className="flex flex-wrap gap-2">
                      {sizes.map((s) => {
                        const available = sizeAvailable(s);
                        return (
                          <button key={s} type="button" disabled={!available} aria-pressed={selectedSize === s}
                            onClick={() => { setSelectedSize(selectedSize === s ? undefined : s); setOptionError(''); }}
                            className={cn(optionBtn, selectedSize === s ? 'border-foreground bg-foreground text-background' : 'border-input hover:border-foreground/40')}>
                            {s}{!available && <span className="sr-only"> ({t('product.unavailableOption')})</span>}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                )}
                {colors.length > 0 && (
                  <fieldset>
                    <legend className="field-label">
                      {t('product.color')}{selectedColor && <span className="font-normal text-muted-foreground">: {selectedColor}</span>}
                    </legend>
                    <div className="flex flex-wrap gap-2">
                      {colors.map((c) => {
                        const available = colorAvailable(c.color);
                        return (
                          <button key={c.color} type="button" disabled={!available} aria-pressed={selectedColor === c.color}
                            onClick={() => { setSelectedColor(selectedColor === c.color ? undefined : c.color); setOptionError(''); }}
                            className={cn(optionBtn, 'gap-2', selectedColor === c.color ? 'border-foreground ring-1 ring-foreground' : 'border-input hover:border-foreground/40')}>
                            <span className="h-5 w-5 rounded-full border border-border" style={{ backgroundColor: c.hex }} aria-hidden="true" />
                            {c.color}{!available && <span className="sr-only"> ({t('product.unavailableOption')})</span>}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                )}
                {optionError && (
                  <p role="alert" className="field-error"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{optionError}</p>
                )}
              </div>
            )}

            {!outOfStock && (
              <div>
                <span className="field-label" id="pdp-qty-label">{t('product.quantity')}</span>
                <QuantityStepper value={quantity} onChange={setQuantity} max={preorder ? 10 : Math.max(1, availableStock)} label={t('product.quantity')} />
              </div>
            )}

            <div className="space-y-2">
              <div className="grid gap-2 sm:grid-cols-2">
                <Button size="lg" onClick={handleBuyNow} disabled={outOfStock}>
                  {outOfStock ? t('product.outOfStock') : preorder ? t('product.preorderNow') : t('product.buyNow')}
                </Button>
                <Button size="lg" variant="primaryOutline" onClick={handleAddToCart} disabled={outOfStock}>
                  <ShoppingCart aria-hidden="true" />{t('product.addToCart')}
                </Button>
              </div>
              {preorder && (
                <p className="flex gap-2 rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm text-foreground/85">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-warning-foreground" aria-hidden="true" />
                  {t('product.preorderNotice')}
                </p>
              )}
              {whatsappOrderUrl && (
                <Button asChild size="lg" variant="outline" className="w-full border-success/40 text-success hover:bg-success/5 hover:text-success">
                  <a href={whatsappOrderUrl} target="_blank" rel="noopener noreferrer" onClick={() => trackContact({ id: product.id, name: product.name, price: product.price })}>
                    <MessageCircle aria-hidden="true" />{t('product.orderOnWhatsApp')}
                  </a>
                </Button>
              )}
            </div>

            <dl className="divide-y divide-border rounded-xl border border-border text-[15px]">
              <div className="flex gap-3 p-4">
                <Truck className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <dt className="font-semibold">{t('product.deliveryTitle')}</dt>
                  {delivery ? (
                    <dd className="mt-1 space-y-0.5 text-foreground/85">
                      <p className="flex justify-between gap-3"><span>{t('product.deliveryInside')}</span><span className="font-medium tabular-nums">{fmt.price(delivery.insideDhaka)}</span></p>
                      <p className="flex justify-between gap-3"><span>{t('product.deliveryOutside')}</span><span className="font-medium tabular-nums">{fmt.price(delivery.outsideDhaka)}</span></p>
                      {delivery.freeDeliveryMinAmount && <p className="text-sm text-muted-foreground">{t('product.freeDelivery', { amount: fmt.price(delivery.freeDeliveryMinAmount) })}</p>}
                    </dd>
                  ) : (
                    <dd className="mt-1 text-muted-foreground">{t('product.deliveryAtCheckout')}</dd>
                  )}
                </div>
              </div>
              {methods.length > 0 && (
                <div className="flex gap-3 p-4">
                  <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <div>
                    <dt className="font-semibold">{t('checkout.paymentMethod')}</dt>
                    <dd className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-foreground/85">{methods.map((m) => <PaymentMethodName key={m} method={m} label={paymentMethodLabel(m, t('checkout.cod'))} />)}</dd>
                  </div>
                </div>
              )}
              <div className="flex gap-3 p-4">
                <RotateCcw className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div>
                  <dt className="font-semibold">{t('product.returnsTitle')}</dt>
                  <dd className="mt-1 text-foreground/85">
                    {t('product.returnsText')}{' '}
                    <Link to="/return-policy" className="tap-safe inline-flex min-h-6 items-center font-medium text-foreground underline underline-offset-4 hover:text-primary">{t('product.returnPolicyLink')}</Link>
                  </dd>
                </div>
              </div>
            </dl>
          </div>
        </div>

        <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,520px)] xl:gap-14">
          <div className="min-w-0 space-y-10">
            {boxContents.length > 0 && (
              <section aria-labelledby="pdp-box">
                <h2 id="pdp-box" className="mb-3 text-xl font-bold">{t('product.boxContents')}</h2>
                <ul className="space-y-2 rounded-xl border border-border p-4 text-[15px]">
                  {boxContents.map((line, i) => (
                    <li key={i} className="flex gap-2.5">
                      <Check className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
                      <span className="min-w-0 text-foreground/90">{line}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {specRows.length > 0 && (
              <section aria-labelledby="pdp-specs">
                <h2 id="pdp-specs" className="mb-3 text-xl font-bold">{t('product.specifications')}</h2>
                <dl className="divide-y divide-border rounded-xl border border-border">
                  {specRows.map((r) => (
                    <div key={r.k} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 px-4 py-3 text-[15px]">
                      <dt className="text-muted-foreground">{r.k}</dt>
                      <dd className="font-medium text-foreground">{r.v}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}

            {product.description && (
              <section aria-labelledby="pdp-desc">
                <h2 id="pdp-desc" className="mb-3 text-xl font-bold">{t('product.description')}</h2>
                <p className="max-w-prose whitespace-pre-line text-base leading-[1.8] text-foreground/90">{product.description}</p>
              </section>
            )}

            {/* No FAQs saved → no heading, no empty accordion, no FAQPage markup. */}
            {faqs.length > 0 && (
              <section aria-labelledby="pdp-faq">
                <h2 id="pdp-faq" className="mb-3 text-xl font-bold">{t('product.faqTitle')}</h2>
                <Accordion type="single" collapsible className="rounded-xl border border-border px-4">
                  {faqs.map((faq, i) => (
                    <AccordionItem key={i} value={`faq-${i}`} className="last:border-b-0">
                      <AccordionTrigger className="text-left text-[15px] font-semibold">{faq.question}</AccordionTrigger>
                      <AccordionContent className="whitespace-pre-line text-[15px] leading-[1.8] text-foreground/85">
                        {faq.answer}
                      </AccordionContent>
                    </AccordionItem>
                  ))}
                </Accordion>
              </section>
            )}
          </div>

          <section id="reviews" aria-labelledby="pdp-reviews" className="scroll-mt-24">
            <h2 id="pdp-reviews" className="mb-3 text-xl font-bold">{t('product.reviewsHeading', { count: fmt.number(summary.count) })}</h2>
            {summary.count > 0 && <RatingInline average={summary.average} count={summary.count} variant="full" className="mb-4" />}
            {reviews.length > 0 ? (
              <ul className="space-y-3">
                {reviews.map((r: Review) => (
                  <li key={r.id} className="rounded-xl border border-border p-4">
                    <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-semibold">{r.customerName}</span>
                      <RatingInline average={r.rating} count={1} variant="full" className="[&>span:nth-child(n+2)]:hidden" />
                      {r.isVerified && <span className="text-sm font-medium text-success">{t('home.verifiedBuyer')}</span>}
                    </div>
                    <p className="text-[15px] text-foreground/90">{r.comment}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-xl border border-dashed border-border p-4 text-[15px] text-muted-foreground">{t('product.noReviews')}</p>
            )}
            <ReviewForm productId={product.id} />
          </section>
        </div>

        {product.inlineCheckout && !outOfStock && (
          <section id="pdp-checkout" className="mt-12 scroll-mt-20 rounded-2xl border border-border bg-card p-4 md:p-6" aria-labelledby="pdp-checkout-title">
            <h2 id="pdp-checkout-title" className="mb-4 text-xl font-bold md:text-2xl">{t('product.orderHere')}</h2>
            <Suspense fallback={<div className="skeleton h-64 rounded-xl" />}>
              <CheckoutPage embedded armed={checkoutArmed} embeddedItem={{ productId: product.id, quantity, size: selectedSize, color: selectedColor }} />
            </Suspense>
          </section>
        )}

        {related.length > 0 && (
          <section className="mt-12" aria-labelledby="pdp-related">
            <h2 id="pdp-related" className="mb-4 text-xl font-bold md:text-2xl">{t('product.related')}</h2>
            <ProductRow label={t('product.related')}>
              {related.map((p, i) => <ProductCard key={p.id} product={p} listId="related_products" listName="Related Products" index={i} />)}
            </ProductRow>
          </section>
        )}
      </div>

    </>
  );
}
