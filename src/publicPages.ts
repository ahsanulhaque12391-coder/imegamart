import type { ComponentType } from 'react';
import { QueryClient } from '@tanstack/react-query';
import { matchPath } from 'react-router-dom';
import ProductSkeleton from '@/components/product/ProductSkeleton';
import { categoriesQuery } from '@/hooks/useCategories';
import { productQuery, productsQuery } from '@/hooks/useProducts';
import { contactInfoQuery, deliveryChargesQuery, flashSaleQuery, heroSlidesQuery, paymentGatewaysQuery, reviewsQuery, trustBarQuery } from '@/hooks/useSettings';
import { lazyPage, type LazyPage } from '@/lib/lazyPage';
import { applyFavicon, loadSiteSettingsFromApi } from '@/lib/siteSettings';

type ShopData = 'products' | 'reviews' | 'payments';
export interface PublicPage {
  path: string;
  Page: LazyPage;
  /** What the page shows first besides the settings and the categories, which every page needs. */
  data?: ShopData[];
  /** While the code or the product loads; without one, grey boxes. */
  Loader?: ComponentType;
  /** The checkout, with only the logo and the cart around it. */
  bare?: boolean;
}

const DocPage = lazyPage(() => import('./pages/DocPage'));
const ShopPage = lazyPage(() => import('./pages/ShopPage'));

/** Every page of the shop. boot.php knows the same addresses, and answers the others with 404. */
export const PUBLIC_PAGES: PublicPage[] = [
  { path: '/', Page: lazyPage(() => import('./pages/Index')), data: ['products', 'reviews'] },
  { path: '/shop', Page: ShopPage, data: ['products', 'reviews'] },
  { path: '/offers', Page: ShopPage, data: ['products', 'reviews'] },
  { path: '/collections/:slug', Page: ShopPage, data: ['products', 'reviews'] },
  { path: '/product/:slug', Page: lazyPage(() => import('./pages/ProductPage')), data: ['reviews', 'payments'], Loader: ProductSkeleton },
  { path: '/cart', Page: lazyPage(() => import('./pages/CartPage')) },
  { path: '/checkout', Page: lazyPage(() => import('./pages/CheckoutPage')), data: ['payments'], bare: true },
  { path: '/contact', Page: lazyPage(() => import('./pages/ContactPage')) },
  { path: '/faq', Page: lazyPage(() => import('./pages/FAQPage')), data: ['payments'] },
  ...['/shipping-policy', '/return-policy', '/refund-policy', '/privacy-policy', '/terms', '/about'].map((path) => ({ path, Page: DocPage })),
  { path: '/wishlist', Page: lazyPage(() => import('./pages/WishlistPage')) },
  { path: '/compare', Page: lazyPage(() => import('./pages/ComparePage')) },
  { path: '/bkash/callback', Page: lazyPage(() => import('./pages/BkashCallback')) },
  { path: '/order-confirmed', Page: lazyPage(() => import('./pages/OrderConfirmation')) },
  { path: '/track-order', Page: lazyPage(() => import('./pages/TrackOrderPage')) },
  { path: '/login', Page: lazyPage(() => import('./pages/CustomerLoginPage')) },
  { path: '/profile', Page: lazyPage(() => import('./pages/CustomerProfilePage')) },
];

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60_000,
      gcTime: 10 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
      refetchOnMount: false,
    },
  },
});

export const loadSettings = () => loadSiteSettingsFromApi().then((settings) => applyFavicon(settings.faviconUrl)).catch(() => undefined);

/**
 * Settles when the page the visitor lands on has its code and what it shows first. Until then the
 * first HTML stands on the screen, with the same page (public/api/utils/first_page.php): drawn
 * earlier, the app would put grey boxes over it. Nothing is fetched twice, the pages ask the same queries.
 */
export function landingReady(): Promise<unknown> {
  const address = window.location.pathname;
  const page = PUBLIC_PAGES.find(({ path }) => matchPath(path, address));
  if (!page) return Promise.resolve();
  const data = {
    products: () => queryClient.prefetchQuery(productsQuery()),
    reviews: () => queryClient.prefetchQuery(reviewsQuery),
    payments: () => queryClient.prefetchQuery(paymentGatewaysQuery),
  };
  let slug = '';
  try {
    slug = matchPath('/product/:slug', address)?.params.slug ?? '';
  } catch { /* malformed address: the page handles it */ }
  return Promise.all([
    page.Page.load().catch(() => undefined), // fails again when the page is drawn, inside its error boundary
    loadSettings(),
    // All of these read the one settings answer.
    queryClient.prefetchQuery(contactInfoQuery),
    queryClient.prefetchQuery(deliveryChargesQuery),
    queryClient.prefetchQuery(flashSaleQuery),
    queryClient.prefetchQuery(heroSlidesQuery),
    queryClient.prefetchQuery(trustBarQuery),
    ...(page.bare ? [] : [queryClient.prefetchQuery(categoriesQuery)]),
    ...(page.data ?? []).map((name) => data[name]()),
    ...(slug ? [queryClient.prefetchQuery(productQuery(slug))] : []),
  ]);
}
