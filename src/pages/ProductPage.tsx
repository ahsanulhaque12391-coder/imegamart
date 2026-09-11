import { useMemo, useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Star, ShoppingCart, Zap, Truck, ChevronRight, Minus, Plus, Shield, RotateCcw, ArrowLeft, Tag, Package, AlertTriangle, Eye, Flame, CheckCircle, CreditCard, Clock } from 'lucide-react';
import { useProduct, useProducts } from '@/hooks/useProducts';
import { useReviews } from '@/hooks/useSettings';
import { useCart } from '@/contexts/CartContext';
import ProductCard from '@/components/product/ProductCard';
import { Button } from '@/components/ui/button';
import BuyNowCheckout from '@/components/checkout/BuyNowCheckout';
import { trackViewContent, trackAddToCart } from '@/lib/pixelEvents';
import { flyToCart } from '@/lib/flyToCart';
import { ProductJsonLd, BreadcrumbJsonLd } from '@/components/seo/JsonLd';
import ProductMediaGallery from '@/components/product/ProductMediaGallery';
import ScarcityTimer from '@/components/conversion/ScarcityTimer';
import StockCounter from '@/components/conversion/StockCounter';
import ReviewForm from '@/components/product/ReviewForm';
import { useI18n } from '@/lib/i18n';
import type { Review } from '@/types';

export default function ProductPage() {
  const navigate = useNavigate();
  const { slug } = useParams<{ slug: string }>();
  const { data: product, isLoading } = useProduct(slug || '');
  const { data: allProducts = [] } = useProducts();
  const { data: allReviews = [] } = useReviews();
  const { addToCart } = useCart();
  const [quantity, setQuantity] = useState(1);
  const [selectedSize, setSelectedSize] = useState<string>();
  const [selectedColor, setSelectedColor] = useState<string>();
  const [activeTab, setActiveTab] = useState<'desc' | 'spec' | 'reviews' | 'attributes'>('desc');
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const { t } = useI18n();
  const [viewingCount] = useState(() => Math.floor(Math.random() * 15) + 5);

  const productReviews = useMemo(() => product ? allReviews.filter((r: Review) => r.productId === product.id) : [], [product, allReviews]);
  const related = useMemo(() => product ? allProducts.filter(p => p.categorySlug === product.categorySlug && p.id !== product.id).slice(0, 4) : [], [product, allProducts]);

  const variantImages = useMemo(() => {
    if (!selectedColor || !product?.variants) return undefined;
    const imgs: string[] = [];
    product.variants.filter(v => v.color === selectedColor).forEach(v => {
      if (v.images && v.images.length > 0) imgs.push(...v.images);
      else if (v.image) imgs.push(v.image);
    });
    return imgs.length > 0 ? imgs : undefined;
  }, [selectedColor, product?.variants]);

  useEffect(() => {
    if (product) trackViewContent({ id: product.id, name: product.name, price: product.price, category: product.category });
  }, [product]);

  const selectedVariantData = product?.variants?.find(v =>
    (!selectedSize || v.size === selectedSize) && (!selectedColor || v.color === selectedColor)
  );
  const displayPrice = selectedVariantData?.price ?? product?.price ?? 0;
  const availableStock = selectedVariantData?.stock ?? product?.stock ?? 0;
  const outOfStock = availableStock <= 0;
  const variantLabel = [selectedSize, selectedColor].filter(Boolean).join('/') || undefined;

  if (isLoading) {
    return (
      <div className="container py-20 text-center">
        <div className="animate-pulse space-y-5 max-w-2xl mx-auto">
          <div className="h-80 bg-secondary/20 rounded-3xl" />
          <div className="h-8 bg-secondary/20 rounded-2xl w-1/3" />
          <div className="h-4 bg-secondary/20 rounded-xl w-1/2" />
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="container py-20 text-center">
        <h1 className="text-2xl font-heading font-bold mb-3">{t('product.notFound')}</h1>
        <Link to="/shop" className="text-primary hover:underline text-sm">{t('product.backToShop')}</Link>
      </div>
    );
  }

  const productUrl = `https://imegamartbd.com/product/${product.slug}`;
  const discount = product.originalPrice ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100) : 0;
  const sizes = [...new Set(product.variants?.map(v => v.size).filter(Boolean))];
  const colors = product.variants?.filter(v => v.color).reduce((acc, v) => {
    if (v.color && !acc.find(a => a.color === v.color)) acc.push({ color: v.color, hex: v.colorHex || '#000' });
    return acc;
  }, [] as { color: string; hex: string }[]) || [];
  const attributes = product.attributes ?? [];
  const hasAttributes = attributes.length > 0;

  const handleAddToCart = (e?: React.MouseEvent<HTMLButtonElement>) => {
    addToCart(product, quantity, { size: selectedSize, color: selectedColor });
    trackAddToCart({ id: product.id, name: product.name, price: displayPrice, category: product.category }, quantity, variantLabel);
    if (e?.currentTarget) {
      // Fly from the main product gallery image if we can find it, else from the button.
      const galleryImg = document.querySelector<HTMLImageElement>('[data-product-gallery] img');
      flyToCart({
        origin: galleryImg ?? e.currentTarget,
        imageEl: galleryImg,
        imageUrl: product.images?.[0],
      });
    }
  };

  const handleBuyNow = () => {
    trackAddToCart({ id: product.id, name: product.name, price: displayPrice, category: product.category }, quantity, variantLabel);
    setCheckoutOpen(true);
  };

  const stockLabel = availableStock > 0
    ? (availableStock < 5 ? `✅ ${t('product.onlyLeft', { count: availableStock })}` : `✅ ${t('product.inStock')}`)
    : `❌ ${t('product.outOfStock')}`;
  const stockLabelDesktop = availableStock > 0
    ? (availableStock < 5 ? `✅ ${t('product.onlyLeft', { count: availableStock })}` : `✅ ${t('product.inStockCount', { count: availableStock })}`)
    : `❌ ${t('product.outOfStock')}`;

  const tabItems = [
    { id: 'desc' as const, label: t('product.description') },
    ...(product.specifications?.length ? [{ id: 'spec' as const, label: t('product.specifications') }] : []),
    ...(hasAttributes ? [{ id: 'attributes' as const, label: `Attributes (${attributes.length})` }] : []),
    { id: 'reviews' as const, label: `${t('product.reviews')} (${productReviews.length})` },
  ];

  return (
    <>
      <Helmet>
        <title>{`${product.name} | I Mega Mart`}</title>
        <meta name="description" content={product.shortDescription || product.description.slice(0, 155)} />
        <link rel="canonical" href={productUrl} />
        {/* Open Graph — Core */}
        <meta property="og:title" content={product.name} />
        <meta property="og:description" content={product.shortDescription || product.description.slice(0, 155)} />
        <meta property="og:image" content={product.images[0]} />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta property="og:url" content={productUrl} />
        <meta property="og:type" content="product" />
        <meta property="og:site_name" content="I Mega Mart" />
        <meta property="og:locale" content="bn_BD" />
        {/* Open Graph — Product (Facebook Dynamic Ads matching) */}
        <meta property="product:price:amount" content={String(displayPrice)} />
        <meta property="product:price:currency" content="BDT" />
        <meta property="product:availability" content={availableStock > 0 ? 'in stock' : 'out of stock'} />
        <meta property="product:condition" content="new" />
        <meta property="product:retailer_item_id" content={String(product.id)} />
        {product.brand && <meta property="product:brand" content={product.brand} />}
        {product.category && <meta property="product:category" content={product.category} />}
        {product.sku && <meta property="product:retailer_part_no" content={product.sku} />}
        {product.originalPrice && product.originalPrice > product.price && (
          <meta property="product:original_price:amount" content={String(product.originalPrice)} />
        )}
        {product.originalPrice && product.originalPrice > product.price && (
          <meta property="product:original_price:currency" content="BDT" />
        )}
        {product.originalPrice && product.originalPrice > product.price && (
          <meta property="product:sale_price:amount" content={String(displayPrice)} />
        )}
        {product.originalPrice && product.originalPrice > product.price && (
          <meta property="product:sale_price:currency" content="BDT" />
        )}
        {/* Twitter Card */}
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={product.name} />
        <meta name="twitter:description" content={product.shortDescription || product.description.slice(0, 155)} />
        <meta name="twitter:image" content={product.images[0]} />
        <meta name="twitter:label1" content="Price" />
        <meta name="twitter:data1" content={`৳${displayPrice.toLocaleString()}`} />
        <meta name="twitter:label2" content="Availability" />
        <meta name="twitter:data2" content={availableStock > 0 ? 'In Stock' : 'Out of Stock'} />
      </Helmet>
      <ProductJsonLd name={product.name} description={product.description} image={product.images[0]} price={displayPrice} sku={product.sku} rating={product.rating} reviewCount={product.reviewCount} inStock={product.stock > 0} url={productUrl} />
      <BreadcrumbJsonLd items={[
        { name: t('nav.home'), url: 'https://imegamartbd.com' },
        { name: t('nav.shop'), url: 'https://imegamartbd.com/shop' },
        { name: product.category, url: `https://imegamartbd.com/shop?cat=${product.categorySlug}` },
        { name: product.name, url: productUrl },
      ]} />

      <main className="pb-8">
        {/* ═══ Mobile Layout ═══ */}
        <div className="md:hidden">
          <div className="relative">
            <button onClick={() => navigate(-1)} className="absolute top-4 left-4 z-20 w-10 h-10 rounded-full bg-background/80 backdrop-blur-xl flex items-center justify-center shadow-sm transition-all duration-500 active:scale-95">
              <ArrowLeft className="w-4 h-4" />
            </button>
            {discount > 0 && <span className="absolute top-4 right-4 z-20 bg-primary text-primary-foreground text-[11px] font-bold px-3.5 py-1.5 rounded-full shadow">-{discount}%</span>}
            <div data-product-gallery>
              <ProductMediaGallery images={product.images} media={product.media} productName={product.name} eager variantImages={variantImages} />
            </div>
          </div>
          <div className="px-5 pt-5 space-y-4">
            <Link to={`/shop?cat=${product.categorySlug}`} className="text-[10px] text-primary/70 font-semibold uppercase tracking-[0.2em] hover:underline">{product.category}</Link>
            <h1 className="text-xl font-heading font-bold leading-snug tracking-tight">{product.name}</h1>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-0.5">
                {[...Array(5)].map((_, i) => <Star key={i} className={`w-3.5 h-3.5 ${i < Math.round(product.rating) ? 'fill-accent text-accent' : 'text-border/30'}`} />)}
              </div>
              <span className="text-xs font-medium">{product.rating}</span>
              <span className="text-xs text-muted-foreground/50">({product.reviewCount} {t('product.reviews')})</span>
            </div>

            {/* Price */}
            <div className="flex items-center gap-3 bg-secondary/15 rounded-2xl px-5 py-4">
              <span className="text-2xl font-heading font-extrabold">৳{displayPrice.toLocaleString()}</span>
              {product.originalPrice && (
                <>
                  <span className="text-sm text-muted-foreground/40 line-through">৳{product.originalPrice.toLocaleString()}</span>
                  <span className="text-[11px] font-bold text-primary bg-primary/8 px-2.5 py-1 rounded-full">-{discount}%</span>
                </>
              )}
            </div>

            <div className="flex items-center justify-between">
              <span className={`text-xs font-medium px-3 py-1.5 rounded-full ${product.stock > 0 ? 'text-success bg-success/8' : 'text-destructive bg-destructive/8'}`}>{stockLabel}</span>
              {product.brand && (
                <span className="text-xs text-muted-foreground/50 flex items-center gap-1"><Tag className="w-3 h-3" /> {product.brand}</span>
              )}
            </div>

            {/* Conversion triggers */}
            <div className="flex items-center gap-3 flex-wrap">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground/70 bg-secondary/20 px-3 py-1.5 rounded-full">
                <Eye className="w-3 h-3 text-primary/60" /> {viewingCount} জন দেখছেন
              </span>
              {availableStock > 0 && availableStock <= 10 && (
                <StockCounter stock={availableStock} />
              )}
              {product.isFlashSale && product.flashSaleEndDate && (
                <ScarcityTimer endDate={product.flashSaleEndDate} className="mt-1" />
              )}
            </div>

            {hasAttributes && (
              <div className="flex flex-wrap gap-2">
                {attributes.slice(0, 4).map((attr, i) => (
                  <span key={i} className="inline-flex items-center gap-1 text-[11px] bg-secondary/20 px-3 py-1.5 rounded-full">
                    <span className="text-muted-foreground/50">{attr.name}:</span>
                    <span className="font-medium">{attr.value}</span>
                  </span>
                ))}
              </div>
            )}

            {sizes.length > 0 && (
              <div>
                <p className="text-[10px] font-semibold mb-2.5 text-muted-foreground/50 uppercase tracking-[0.2em]">{t('product.size')}</p>
                <div className="flex gap-2 flex-wrap">
                  {sizes.map(s => (
                    <button key={s} onClick={() => setSelectedSize(selectedSize === s ? undefined : s)}
                      className={`px-4 py-2.5 rounded-full text-sm font-medium transition-all duration-500 ${selectedSize === s ? 'bg-primary/10 text-primary ring-1 ring-primary/30' : 'bg-secondary/20 hover:bg-secondary/40'}`}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {colors.length > 0 && (
              <div>
                <p className="text-[10px] font-semibold mb-2.5 text-muted-foreground/50 uppercase tracking-[0.2em]">
                  {t('product.color')} {selectedColor && <span className="normal-case font-normal text-foreground/60">— {selectedColor}</span>}
                </p>
                <div className="flex gap-3">
                  {colors.map(c => (
                    <button key={c.color} onClick={() => setSelectedColor(selectedColor === c.color ? undefined : c.color)} title={c.color}
                      className={`w-10 h-10 rounded-full transition-all duration-500 ${selectedColor === c.color ? 'ring-2 ring-primary ring-offset-2 scale-110' : 'ring-1 ring-border/20'}`}
                      style={{ backgroundColor: c.hex }} />
                  ))}
                </div>
              </div>
            )}

            <div>
              <p className="text-[10px] font-semibold mb-2.5 text-muted-foreground/50 uppercase tracking-[0.2em]">{t('product.quantity')}</p>
              <div className="flex items-center gap-0 border border-border/15 rounded-full w-fit overflow-hidden">
                <button onClick={() => setQuantity(q => Math.max(1, q - 1))} className="px-4 py-3 hover:bg-secondary/30 transition-all duration-500"><Minus className="w-4 h-4" /></button>
                <span className="px-5 py-3 text-sm font-bold min-w-[48px] text-center">{quantity}</span>
                <button onClick={() => setQuantity(q => q + 1)} className="px-4 py-3 hover:bg-secondary/30 transition-all duration-500"><Plus className="w-4 h-4" /></button>
              </div>
            </div>

            {/* Inline action buttons — directly under product info */}
            <div className="flex gap-2.5 pt-1">
              <Button className="flex-1 h-12 text-sm gap-2" onClick={(e) => handleAddToCart(e)} disabled={outOfStock}>
                <ShoppingCart className="w-4 h-4" /> {t('product.addToCart')}
              </Button>
              <Button variant="outline" className="flex-1 h-12 text-sm border-primary/30 text-primary hover:bg-primary hover:text-primary-foreground gap-2" onClick={handleBuyNow} disabled={outOfStock}>
                <Zap className="w-4 h-4" /> {t('product.buyNow')}
              </Button>
            </div>

            <div className="grid grid-cols-3 gap-3 py-3">
              {[
                { icon: Truck, label: t('product.fastDelivery'), sub: 'ঢাকায় ২৪ ঘণ্টা' },
                { icon: Shield, label: t('product.safePayment'), sub: 'bKash / COD' },
                { icon: RotateCcw, label: t('product.easyReturn'), sub: 'হ্যাসেল ফ্রি' },
              ].map(({ icon: Icon, label, sub }) => (
                <div key={label} className="flex flex-col items-center gap-2 text-center p-3 rounded-2xl bg-secondary/10 border border-border/5">
                  <div className="w-9 h-9 rounded-xl bg-primary/8 flex items-center justify-center">
                    <Icon className="w-4 h-4 text-primary" />
                  </div>
                  <span className="text-[9px] font-semibold leading-tight">{label}</span>
                  <span className="text-[8px] text-muted-foreground/40 leading-tight">{sub}</span>
                </div>
              ))}
            </div>

            {/* Extra trust row */}
            <div className="flex items-center gap-2 py-2 text-[10px] text-muted-foreground/50">
              <CheckCircle className="w-3 h-3 text-success shrink-0" />
              <span>১০০% অরিজিনাল পণ্য • নিরাপদ পেমেন্ট • দ্রুত ডেলিভারি</span>
            </div>
          </div>
        </div>

        {/* ═══ Desktop Layout ═══ */}
        <div className="container hidden md:block py-8">
          <nav className="flex items-center gap-2 text-sm text-muted-foreground/50 mb-8">
            <button onClick={() => navigate(-1)} className="flex items-center gap-1.5 text-foreground hover:text-primary transition-colors duration-500 font-medium">
              <ArrowLeft className="w-4 h-4" /> {t('product.goBack')}
            </button>
            <span className="text-border/30">|</span>
            <Link to="/" className="hover:text-primary transition-colors duration-500">{t('nav.home')}</Link>
            <ChevronRight className="w-3.5 h-3.5" />
            <Link to="/shop" className="hover:text-primary transition-colors duration-500">{t('nav.shop')}</Link>
            <ChevronRight className="w-3.5 h-3.5" />
            <span className="text-foreground font-medium line-clamp-1">{product.name}</span>
          </nav>

          <div className="grid md:grid-cols-2 gap-12 lg:gap-16">
            <div data-product-gallery>
              <ProductMediaGallery images={product.images} media={product.media} productName={product.name} eager variantImages={variantImages} />
            </div>
            <div>
              <Link to={`/shop?cat=${product.categorySlug}`} className="text-[10px] text-primary/60 font-medium uppercase tracking-[0.2em] hover:underline">{product.category}</Link>
              <h1 className="text-2xl lg:text-3xl font-heading font-bold mt-2 mb-3 tracking-tight">{product.name}</h1>

              <div className="flex items-center gap-2.5 mb-5">
                <div className="flex items-center gap-0.5">
                  {[...Array(5)].map((_, i) => <Star key={i} className={`w-4 h-4 ${i < Math.round(product.rating) ? 'fill-accent text-accent' : 'text-border/20'}`} />)}
                </div>
                <span className="text-sm font-medium">{product.rating}</span>
                <span className="text-sm text-muted-foreground/50">({product.reviewCount} {t('product.reviews')})</span>
                {product.brand && (
                  <span className="text-xs text-muted-foreground/40 ml-2 flex items-center gap-1 border-l border-border/10 pl-3">
                    <Tag className="w-3 h-3" /> {product.brand}
                  </span>
                )}
              </div>

              <div className="flex items-baseline gap-3.5 mb-5 p-5 bg-secondary/10 rounded-2xl">
                <span className="text-3xl font-heading font-extrabold">৳{displayPrice.toLocaleString()}</span>
                {product.originalPrice && (
                  <>
                    <span className="text-lg text-muted-foreground/40 line-through">৳{product.originalPrice.toLocaleString()}</span>
                    <span className="text-sm font-bold text-primary bg-primary/8 px-3 py-1 rounded-full">-{discount}%</span>
                  </>
                )}
              </div>

              <div className="mb-5 flex items-center gap-3 flex-wrap">
                <span className={`text-sm font-medium ${product.stock > 0 ? 'text-success' : 'text-destructive'}`}>{stockLabelDesktop}</span>
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground/60 bg-secondary/15 px-3 py-1.5 rounded-full">
                  <Eye className="w-3.5 h-3.5 text-primary/50" /> {viewingCount} জন এখন দেখছেন
                </span>
              </div>

              {availableStock > 0 && availableStock <= 10 && (
                <div className="mb-5">
                  <StockCounter stock={availableStock} />
                </div>
              )}
              {product.isFlashSale && product.flashSaleEndDate && (
                <ScarcityTimer endDate={product.flashSaleEndDate} className="mb-5" />
              )}

              {hasAttributes && (
                <div className="mb-5 p-4 rounded-2xl bg-secondary/10">
                  <div className="flex items-center gap-1.5 mb-2.5">
                    <Package className="w-3.5 h-3.5 text-primary/60" />
                    <span className="text-[10px] font-semibold text-muted-foreground/50 uppercase tracking-[0.2em]">Product Details</span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-5 gap-y-2">
                    {attributes.map((attr, i) => (
                      <div key={i} className="flex items-center justify-between text-sm py-1">
                        <span className="text-muted-foreground/50">{attr.name}</span>
                        <span className="font-medium">{attr.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {sizes.length > 0 && (
                <div className="mb-5">
                  <p className="text-[10px] font-semibold mb-2.5 text-muted-foreground/50 uppercase tracking-[0.2em]">{t('product.size')}:</p>
                  <div className="flex gap-2.5 flex-wrap">
                    {sizes.map(s => (
                      <button key={s} onClick={() => setSelectedSize(selectedSize === s ? undefined : s)}
                        className={`px-5 py-2.5 rounded-full text-sm font-medium transition-all duration-500 ${selectedSize === s ? 'bg-primary/10 text-primary ring-1 ring-primary/30' : 'bg-secondary/20 hover:bg-secondary/40'}`}>
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {colors.length > 0 && (
                <div className="mb-5">
                  <p className="text-[10px] font-semibold mb-2.5 text-muted-foreground/50 uppercase tracking-[0.2em]">{t('product.color')}: {selectedColor && <span className="font-normal normal-case text-foreground/60">{selectedColor}</span>}</p>
                  <div className="flex gap-3">
                    {colors.map(c => (
                      <button key={c.color} onClick={() => setSelectedColor(selectedColor === c.color ? undefined : c.color)} title={c.color}
                        className={`w-10 h-10 rounded-full transition-all duration-500 ${selectedColor === c.color ? 'ring-2 ring-primary ring-offset-2 scale-110' : 'ring-1 ring-border/15 hover:ring-foreground/20'}`}
                        style={{ backgroundColor: c.hex }} />
                    ))}
                  </div>
                </div>
              )}

              <div className="mb-6">
                <p className="text-[10px] font-semibold mb-2.5 text-muted-foreground/50 uppercase tracking-[0.2em]">{t('product.quantity')}:</p>
                <div className="flex items-center gap-0 border border-border/15 rounded-full w-fit overflow-hidden">
                  <button onClick={() => setQuantity(q => Math.max(1, q - 1))} className="px-4 py-3 hover:bg-secondary/30 transition-all duration-500"><Minus className="w-4 h-4" /></button>
                  <span className="px-6 py-3 text-sm font-bold min-w-[52px] text-center">{quantity}</span>
                  <button onClick={() => setQuantity(q => q + 1)} className="px-4 py-3 hover:bg-secondary/30 transition-all duration-500"><Plus className="w-4 h-4" /></button>
                </div>
              </div>

              <div className="flex gap-3.5 mb-6">
                <Button className="flex-1 h-13 text-sm gap-2" size="lg" onClick={(e) => handleAddToCart(e)} disabled={outOfStock}>
                  <ShoppingCart className="w-4 h-4" /> {t('product.addToCart')}
                </Button>
                <Button variant="outline" className="flex-1 h-13 text-sm border-primary/30 text-primary hover:bg-primary hover:text-primary-foreground gap-2" size="lg" onClick={handleBuyNow} disabled={outOfStock}>
                  <Zap className="w-4 h-4" /> {t('product.buyNow')}
                </Button>
              </div>

              <div className="border-t border-border/10 pt-5 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { icon: Truck, label: t('product.fastDelivery'), sub: 'ঢাকায় ২৪ ঘণ্টায়' },
                    { icon: Shield, label: '১০০% অরিজিনাল', sub: 'গ্যারান্টিযুক্ত' },
                    { icon: CreditCard, label: t('product.safePayment'), sub: 'bKash / COD' },
                    { icon: RotateCcw, label: t('product.easyReturn'), sub: 'হ্যাসেল ফ্রি' },
                  ].map(({ icon: Icon, label, sub }) => (
                    <div key={label} className="flex items-center gap-3 p-3 rounded-xl bg-secondary/8 border border-border/5">
                      <div className="w-9 h-9 rounded-lg bg-primary/8 flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4 text-primary" />
                      </div>
                      <div>
                        <p className="text-xs font-medium">{label}</p>
                        <p className="text-[10px] text-muted-foreground/40">{sub}</p>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-2 text-[11px] text-muted-foreground/40">
                  <CheckCircle className="w-3.5 h-3.5 text-success shrink-0" />
                  <span>১০০% অরিজিনাল পণ্য • নিরাপদ পেমেন্ট • দ্রুত ডেলিভারি সারাদেশে</span>
                </div>
                {product.weight && <p className="flex items-center gap-2.5 text-sm text-muted-foreground/50"><Package className="w-4 h-4 text-primary/50" /> Weight: {product.weight}</p>}
              </div>
            </div>
          </div>
        </div>

        {/* ═══ Tabs ═══ */}
        <div className="container mt-8 md:mt-14 border-t border-border/10 pt-6 md:pt-8">
          <div className="flex gap-1 overflow-x-auto mb-6 md:mb-8 -mx-4 px-4 md:mx-0 md:px-0">
            {tabItems.map(tab => (
              <button key={tab.id} onClick={() => setActiveTab(tab.id)}
                className={`px-5 py-3 text-sm font-medium rounded-full transition-all duration-500 shrink-0 ${activeTab === tab.id ? 'bg-primary/8 text-primary' : 'text-muted-foreground/50 hover:bg-secondary/30 hover:text-foreground'}`}>
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === 'desc' && (
            <div className="prose prose-sm max-w-none text-foreground/70">
              <p className="whitespace-pre-line leading-[1.8]">{product.description}</p>
            </div>
          )}

          {activeTab === 'spec' && product.specifications && (
            <div className="max-w-xl">
              {product.specifications.map((s, i) => (
                <div key={i} className="flex justify-between py-3.5 border-b border-border/10 text-sm last:border-0">
                  <span className="text-muted-foreground/50">{s.key}</span>
                  <span className="font-medium">{s.value}</span>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'attributes' && hasAttributes && (
            <div className="max-w-xl">
              {attributes.map((attr, i) => (
                <div key={i} className="flex justify-between py-3.5 border-b border-border/10 text-sm last:border-0">
                  <span className="text-muted-foreground/50 flex items-center gap-2"><Tag className="w-3.5 h-3.5 text-primary/50" /> {attr.name}</span>
                  <span className="font-medium">{attr.value}</span>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'reviews' && (
            <div className="space-y-4">
              {productReviews.length > 0 ? productReviews.map((r: Review) => (
                <div key={r.id} className="bg-card rounded-3xl p-5 md:p-6 shadow-[0_2px_12px_-4px_hsl(0_0%_0%/0.04)]">
                  <div className="flex items-center gap-3 mb-3">
                    <div className="w-10 h-10 rounded-full bg-primary/6 flex items-center justify-center">
                      <span className="text-xs font-bold text-primary">{r.customerName.charAt(0)}</span>
                    </div>
                    <span className="text-sm font-medium">{r.customerName}</span>
                    <div className="flex gap-0.5">
                      {[...Array(5)].map((_, i) => <Star key={i} className={`w-3.5 h-3.5 ${i < r.rating ? 'fill-accent text-accent' : 'text-border/20'}`} />)}
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground/60 leading-relaxed">{r.comment}</p>
                </div>
              )) : <p className="text-sm text-muted-foreground/40 py-8 text-center">{t('product.noReviews')}</p>}
              <ReviewForm productId={product.id} />
            </div>
          )}
        </div>

        {/* Related */}
        {related.length > 0 && (
          <div className="container mt-14 md:mt-20">
            <div className="mb-8">
              <h2 className="!mb-0 text-xl md:text-2xl tracking-tight">{t('product.related')}</h2>
              <div className="w-10 h-0.5 bg-primary/40 rounded-full mt-3" />
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 md:gap-7">
              {related.map(p => <ProductCard key={p.id} product={p} />)}
            </div>
          </div>
        )}

      </main>

      <BuyNowCheckout open={checkoutOpen} onClose={() => setCheckoutOpen(false)} product={product} quantity={quantity} selectedVariant={{ size: selectedSize, color: selectedColor }} />
    </>
  );
}
