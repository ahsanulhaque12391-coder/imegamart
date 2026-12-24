import { memo } from 'react';
import { Helmet } from 'react-helmet-async';
import { BreadcrumbJsonLd, FaqJsonLd, ProductJsonLd } from '@/components/seo/JsonLd';
import { useProductReviews } from '@/hooks/useReviewSummary';
import { useDeliveryCharges } from '@/hooks/useSettings';
import { formatPrice } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import { categoryPath } from '@/lib/storeLinks';
import type { Product } from '@/types';

/**
 * Admin save stores text HTML-escaped, so a stored SEO description can hold
 * "kids&#39; toys". Helmet sets the attribute verbatim, and Google then
 * prints the entity literally — decode to plain text first. A <textarea>
 * decodes entities without executing markup.
 */
function decodeMetaText(value: string): string {
  if (!value || !value.includes('&')) return value;
  const el = document.createElement('textarea');
  let out = value;
  // Decode until stable: re-saving in admin compounds escaping ("&amp;#39;").
  for (let i = 0; i < 3 && out.includes('&'); i++) {
    el.innerHTML = out;
    if (el.value === out) break;
    out = el.value;
  }
  return out;
}

/** Title, link preview and what Google reads about a product. */
function ProductHead({ product }: { product: Product }) {
  const { t } = useI18n();
  const { summary } = useProductReviews(product.id);
  const { data: delivery } = useDeliveryCharges();
  const productUrl = `${SITE_ORIGIN}/product/${product.slug}`;
  const metaDescription = decodeMetaText(product.seoDescription || product.shortDescription || product.description).slice(0, 155);
  const metaTitle = decodeMetaText(product.seoTitle || product.name);
  // Facebook and Google need an absolute image URL; uploads are stored as site paths.
  const shareImage = product.images[0] ? new URL(product.images[0], SITE_ORIGIN).href : `${SITE_ORIGIN}/brand/og-image-v2.png`;

  return (
    <>
      <Helmet>
        <title>{`${metaTitle} | I Mega Mart`}</title>
        <meta name="description" content={metaDescription} />
        <link rel="canonical" href={productUrl} />
        <meta property="og:title" content={metaTitle} />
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
        <meta name="twitter:title" content={metaTitle} />
        <meta name="twitter:description" content={metaDescription} />
        <meta name="twitter:image" content={shareImage} />
        <meta name="twitter:label1" content="Price" />
        <meta name="twitter:data1" content={formatPrice(product.price, 'en')} />
        <meta name="twitter:label2" content="Availability" />
        <meta name="twitter:data2" content={product.stock > 0 ? 'In Stock' : 'Out of Stock'} />
      </Helmet>
      <ProductJsonLd
        name={product.name} description={product.description} image={shareImage} price={product.price}
        sku={product.sku} brand={product.brand} rating={summary.average} reviewCount={summary.count}
        inStock={product.stock > 0} url={productUrl} delivery={delivery}
      />
      <BreadcrumbJsonLd items={[
        { name: t('nav.home'), url: SITE_ORIGIN },
        { name: t('nav.shop'), url: `${SITE_ORIGIN}/shop` },
        ...(product.category && product.categorySlug ? [{ name: product.category, url: `${SITE_ORIGIN}${categoryPath(product.categorySlug)}` }] : []),
        { name: product.name, url: productUrl },
      ]} />
      <FaqJsonLd faqs={product.faqs ?? []} />
    </>
  );
}

export default memo(ProductHead);
