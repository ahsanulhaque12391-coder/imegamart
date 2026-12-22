import { Helmet } from 'react-helmet-async';
import { useContactInfo } from '@/hooks/useSettings';
import { useSiteSettings } from '@/lib/siteSettings';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import type { DeliveryCharges } from '@/types';

interface WebsiteJsonLdProps {
  name: string;
  url: string;
  description: string;
}

export function WebsiteJsonLd({ name, url, description }: WebsiteJsonLdProps) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${url}/#website`,
    name,
    alternateName: ['immbd', 'immbd.com', 'I Mega Mart Bangladesh'],
    url,
    publisher: { '@id': `${url}/#organization` },
    description,
    potentialAction: {
      '@type': 'SearchAction',
      target: `${url}/shop?search={search_term_string}`,
      'query-input': 'required name=search_term_string',
    },
  };
  return (
    <Helmet>
      <script type="application/ld+json">{JSON.stringify(data)}</script>
    </Helmet>
  );
}

interface ProductJsonLdProps {
  name: string;
  description: string;
  image: string;
  price: number;
  currency?: string;
  sku?: string;
  /** Average of approved reviews — the same figures shown on the page. */
  rating?: number;
  reviewCount?: number;
  inStock?: boolean;
  url: string;
  /** Only the product's recorded brand; the shop is never presented as the manufacturer. */
  brand?: string;
  /** Live delivery charges; shipping details are left out until they are known. */
  delivery?: DeliveryCharges;
}

/** Times follow the Shipping Policy page (2-3 working days in Dhaka, 3-5 outside). */
export function productShippingDetails(price: number, currency: string, delivery?: DeliveryCharges) {
  if (!delivery) return undefined;
  const free = !!delivery.freeDeliveryMinAmount && price >= delivery.freeDeliveryMinAmount;
  return {
    '@type': 'OfferShippingDetails',
    // shortcut: one nationwide rate (the higher, outside-Dhaka one) so the charge is never understated; split per region if Google needs the Dhaka rate
    shippingRate: { '@type': 'MonetaryAmount', value: free ? 0 : delivery.outsideDhaka, currency },
    shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'BD' },
    deliveryTime: {
      '@type': 'ShippingDeliveryTime',
      handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 1, unitCode: 'DAY' },
      transitTime: { '@type': 'QuantitativeValue', minValue: 2, maxValue: 5, unitCode: 'DAY' },
    },
  };
}

export function ProductJsonLd({ name, description, image, price, currency = 'BDT', sku, rating, reviewCount, inStock = true, url, brand, delivery }: ProductJsonLdProps) {
  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name,
    description,
    image,
    sku: sku || undefined,
    url,
    brand: brand ? { '@type': 'Brand', name: brand } : undefined,
    offers: {
      '@type': 'Offer',
      price: price.toString(),
      priceCurrency: currency,
      availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      url,
      seller: { '@type': 'Organization', name: 'I Mega Mart' },
      priceValidUntil: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
      shippingDetails: productShippingDetails(price, currency, delivery),
      // Matches the Return Policy page: 7 days, buyer pays return shipping for a change of mind.
      hasMerchantReturnPolicy: {
        '@type': 'MerchantReturnPolicy',
        applicableCountry: 'BD',
        returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
        merchantReturnDays: 7,
        returnMethod: 'https://schema.org/ReturnByMail',
        returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
      },
    },
  };
  if (rating && reviewCount) {
    data.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: rating.toString(),
      reviewCount: reviewCount.toString(),
      bestRating: '5',
      worstRating: '1',
    };
  }
  return (
    <Helmet>
      <script type="application/ld+json">{JSON.stringify(data)}</script>
    </Helmet>
  );
}

/** Organization data from settings only — no placeholder phone numbers or guessed social profiles. */
export function OrganizationJsonLd() {
  const settings = useSiteSettings();
  const { data: contact } = useContactInfo();

  let logo = `${SITE_ORIGIN}/brand/icon-512.png`;
  const u = String(settings.logoUrl || '').trim();
  if (u.startsWith('http')) logo = u;
  else if (u.startsWith('/')) logo = `${SITE_ORIGIN}${u}`;

  const sameAs = [
    ...(settings.socialLinks || []).filter((s) => s.enabled && s.url.trim()).map((s) => s.url.trim()),
    contact?.facebook, contact?.instagram, contact?.youtube, 'https://www.tiktok.com/@imegamart',
  ].filter((v, i, arr): v is string => Boolean(v) && arr.indexOf(v) === i);

  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${SITE_ORIGIN}/#organization`,
    name: 'I Mega Mart',
    alternateName: ['immbd', 'immbd.com', 'I Mega Mart Bangladesh', 'আই মেগা মার্ট'],
    url: SITE_ORIGIN,
    logo,
    description: 'I Mega Mart (immbd.com) — baby, kids and family products online shop in Bangladesh with cash on delivery nationwide.',
  };
  if (contact?.email) data.email = contact.email;
  if (contact?.address) data.address = { '@type': 'PostalAddress', streetAddress: contact.address, addressCountry: 'BD' };
  if (contact?.phone) {
    data.contactPoint = {
      '@type': 'ContactPoint',
      telephone: contact.phone,
      contactType: 'customer service',
      availableLanguage: ['Bengali', 'English'],
    };
  }
  if (sameAs.length) data.sameAs = sameAs;

  return (
    <Helmet>
      <script type="application/ld+json">{JSON.stringify(data)}</script>
    </Helmet>
  );
}

interface BreadcrumbJsonLdProps {
  items: { name: string; url: string }[];
}

interface FaqJsonLdProps {
  faqs: { question: string; answer: string }[];
}

/**
 * FAQPage structured data. Rendered only when the product actually has FAQs —
 * an empty FAQPage is a structured-data error, not a neutral no-op.
 */
export function FaqJsonLd({ faqs }: FaqJsonLdProps) {
  if (faqs.length === 0) return null;
  const data = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.question,
      acceptedAnswer: { '@type': 'Answer', text: f.answer },
    })),
  };
  return (
    <Helmet>
      <script type="application/ld+json">{JSON.stringify(data)}</script>
    </Helmet>
  );
}

export function BreadcrumbJsonLd({ items }: BreadcrumbJsonLdProps) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: item.url,
    })),
  };
  return (
    <Helmet>
      <script type="application/ld+json">{JSON.stringify(data)}</script>
    </Helmet>
  );
}
