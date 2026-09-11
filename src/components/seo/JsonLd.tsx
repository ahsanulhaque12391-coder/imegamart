import { Helmet } from 'react-helmet-async';
import { useContactInfo } from '@/hooks/useSettings';
import { useSiteSettings } from '@/lib/siteSettings';

interface WebsiteJsonLdProps {
  name: string;
  url: string;
  description: string;
}

export function WebsiteJsonLd({ name, url, description }: WebsiteJsonLdProps) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name,
    url,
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
}

export function ProductJsonLd({ name, description, image, price, currency = 'BDT', sku, rating, reviewCount, inStock = true, url, brand }: ProductJsonLdProps) {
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

  let logo = 'https://imegamartbd.com/logo.png';
  const u = String(settings.logoUrl || '').trim();
  if (u.startsWith('http')) logo = u;
  else if (u.startsWith('/')) logo = `https://imegamartbd.com${u}`;

  const sameAs = [
    ...(settings.socialLinks || []).filter((s) => s.enabled && s.url.trim()).map((s) => s.url.trim()),
    contact?.facebook, contact?.instagram, contact?.youtube,
  ].filter((v, i, arr): v is string => Boolean(v) && arr.indexOf(v) === i);

  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'I Mega Mart',
    url: 'https://imegamartbd.com',
    logo,
  };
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
