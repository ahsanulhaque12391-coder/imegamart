import { Helmet } from 'react-helmet-async';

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
  rating?: number;
  reviewCount?: number;
  inStock?: boolean;
  url: string;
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
    brand: brand ? { '@type': 'Brand', name: brand } : { '@type': 'Brand', name: 'I Mega Mart' },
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

export function OrganizationJsonLd() {
  // Read logoUrl from localStorage at render time so this stays a side-effect free schema component
  let logo = 'https://imegamartbd.com/logo.png';
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem('imegamart_site_settings') : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.logoUrl) {
        const u = String(parsed.logoUrl).trim();
        if (u.startsWith('http')) logo = u;
        else if (u.startsWith('/')) logo = `https://imegamartbd.com${u}`;
        else if (u && !u.startsWith('data:') && !u.startsWith('blob:')) logo = `https://imegamartbd.com/${u}`;
      }
    }
  } catch { /* ignore malformed logo URL */ }

  const data = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'I Mega Mart',
    url: 'https://imegamartbd.com',
    logo,
    contactPoint: {
      '@type': 'ContactPoint',
      telephone: '+880-1700-000000',
      contactType: 'customer service',
      availableLanguage: ['Bengali', 'English'],
    },
    sameAs: [
      'https://facebook.com/imegamart',
      'https://instagram.com/imegamart',
    ],
  };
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
