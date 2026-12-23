import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes, useLocation, useNavigationType, Navigate } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';

import { CartProvider } from '@/contexts/CartContext';
import { MobileMenuProvider } from '@/contexts/MobileMenuContext';
import { CustomerAuthProvider } from '@/contexts/CustomerAuthContext';
import Header from '@/components/layout/Header';
import CheckoutHeader from '@/components/layout/CheckoutHeader';
const Footer = lazy(() => import('@/components/layout/Footer'));
const MobileBottomNav = lazy(() => import('@/components/layout/MobileBottomNav'));
const FloatingCart = lazy(() => import('@/components/layout/FloatingCart'));
const WhatsAppButton = lazy(() => import('@/components/layout/WhatsAppButton'));
const MobileMenuDrawer = lazy(() => import('@/components/layout/MobileMenuDrawer'));
const SonnerToaster = lazy(() => import('@/components/ui/sonner').then(m => ({ default: m.Toaster })));
const Toaster = lazy(() => import('@/components/ui/toaster').then(m => ({ default: m.Toaster })));
import ErrorBoundary from '@/components/ErrorBoundary';
import { ADMIN_PATH, resolveAdminBase } from '@/lib/adminPath';
import { useSiteSettingsStore } from '@/lib/siteSettings';
import { captureClickIds } from '@/lib/clickIds';
import { getSettings, getProductBySlug, getReviews, getDeliveryCharges, getContactInfo } from '@/services/api';
import { getPaymentGatewayConfig } from '@/services/paymentConfig';
import ProductSkeleton from '@/components/product/ProductSkeleton';
// Not lazy: it has to be in place before a page reports its own events.
import TrackingScripts from '@/components/TrackingScripts';

// Public pages
const HomePage = lazy(() => import('./pages/Index'));
const ShopPage = lazy(() => import('./pages/ShopPage'));
const ProductPage = lazy(() => import('./pages/ProductPage'));
const CartPage = lazy(() => import('./pages/CartPage'));
const CheckoutPage = lazy(() => import('./pages/CheckoutPage'));
const ContactPage = lazy(() => import('./pages/ContactPage'));
const FAQPage = lazy(() => import('./pages/FAQPage'));
const ShippingPolicy = lazy(() => import('./pages/ShippingPolicy'));
const ReturnPolicy = lazy(() => import('./pages/ReturnPolicy'));
const RefundPolicy = lazy(() => import('./pages/RefundPolicy'));
const PrivacyPolicy = lazy(() => import('./pages/PrivacyPolicy'));
const TermsPage = lazy(() => import('./pages/TermsPage'));
const AboutPage = lazy(() => import('./pages/AboutPage'));
const WishlistPage = lazy(() => import('./pages/WishlistPage'));
const ComparePage = lazy(() => import('./pages/ComparePage'));
const NotFound = lazy(() => import('./pages/NotFound'));
const BkashCallback = lazy(() => import('./pages/BkashCallback'));
const CustomerLoginPage = lazy(() => import('./pages/CustomerLoginPage'));
const CustomerProfilePage = lazy(() => import('./pages/CustomerProfilePage'));
const OrderConfirmation = lazy(() => import('./pages/OrderConfirmation'));
const TrackOrderPage = lazy(() => import('./pages/TrackOrderPage'));

// Admin pages
const AdminLogin = lazy(() => import('./pages/admin/AdminLogin'));
const AdminForgotPassword = lazy(() => import('./pages/admin/AdminForgotPassword'));
const AdminResetPassword = lazy(() => import('./pages/admin/AdminResetPassword'));
const AdminLayout = lazy(() => import('./components/admin/AdminLayout'));
const AdminGuard = lazy(() => import('./components/admin/AdminGuard'));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'));
const AdminProducts = lazy(() => import('./pages/admin/AdminProducts'));
const AdminOrders = lazy(() => import('./pages/admin/AdminOrders'));
const AdminCategories = lazy(() => import('./pages/admin/AdminCategories'));
const AdminCoupons = lazy(() => import('./pages/admin/AdminCoupons'));
const AdminCourier = lazy(() => import('./pages/admin/AdminCourier'));
const AdminFraudChecker = lazy(() => import('./pages/admin/AdminFraudChecker'));
const AdminOrderGuard = lazy(() => import('./pages/admin/AdminOrderGuard'));
const AdminContent = lazy(() => import('./pages/admin/AdminContent'));
const AdminSettings = lazy(() => import('./pages/admin/AdminSettings'));
const AdminSystemMonitor = lazy(() => import('./pages/admin/AdminSystemMonitor'));
const AdminBackups = lazy(() => import('./pages/admin/AdminBackups'));
const AdminSystemLogs = lazy(() => import('./pages/admin/AdminSystemLogs'));
const AdminThemes = lazy(() => import('./pages/admin/AdminThemes'));
const AdminReviews = lazy(() => import('./pages/admin/AdminReviews'));
const AdminSubscribers = lazy(() => import('./pages/admin/AdminSubscribers'));
const AdminPayments = lazy(() => import('./pages/admin/AdminPayments'));
const AdminMoney = lazy(() => import('./pages/admin/AdminMoney'));
const AdminLeads = lazy(() => import('./pages/admin/AdminLeads'));
const AdminDatabase = lazy(() => import('./pages/admin/AdminDatabase'));

const queryClient = new QueryClient({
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

// Start what the first screen needs while the route's code is still loading:
// the public settings (they name the hero image — consumes the index.html
// preload) and, on a product URL, that product (boot.php has its photo on screen).
// Both reuse the exact queries the pages make, so nothing is fetched twice.
if (typeof window !== 'undefined') {
  void getSettings().catch(() => undefined);
  if (window.location.pathname === '/checkout') {
    // Checkout's critical data in parallel with the route chunk, not after it:
    // delivery charges, payment gateways and contact info all derive from the
    // settings fetch above / one small endpoint, so this costs no extra round
    // trips and removes the render waterfall on phones.
    void queryClient.prefetchQuery({ queryKey: ['deliveryCharges'], queryFn: getDeliveryCharges });
    void queryClient.prefetchQuery({ queryKey: ['contactInfo'], queryFn: getContactInfo });
    void queryClient.prefetchQuery({ queryKey: ['paymentGateways'], queryFn: getPaymentGatewayConfig });
  }
  const productSlug = window.location.pathname.match(/^\/product\/([^/?#]+)/)?.[1];
  if (productSlug) {
    // The rating row above the price comes from the reviews list; loading it
    // with the product keeps the header from shifting when it arrives.
    void queryClient.prefetchQuery({ queryKey: ['reviews'], queryFn: getReviews });
    try {
      const slug = decodeURIComponent(productSlug);
      void queryClient.prefetchQuery({ queryKey: ['product', slug], queryFn: () => getProductBySlug(slug) });
    } catch { /* malformed URL: the page handles it */ }
  }
}


/** Mount non-critical chrome (toasters, floating buttons, drawer) after load+idle
 * or first interaction, so their chunks/parse stay off the TBT window. State
 * they read (cart/menu) lives in providers above, so opening the menu before
 * the drawer mounts still works — it renders open when it arrives. */
function useDeferredMount(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let done = false;
    const run = () => { if (!done) { done = true; setReady(true); } };
    const events = ['pointerdown', 'keydown', 'touchstart'] as const;
    events.forEach(ev => window.addEventListener(ev, run, { once: true, passive: true }));
    let idle: ReturnType<typeof setTimeout> | number | undefined;
    const arm = () => {
      if ('requestIdleCallback' in window) idle = window.requestIdleCallback(run, { timeout: 2500 });
      else idle = globalThis.setTimeout(run, 1200);
    };
    if (document.readyState === 'complete') arm();
    else window.addEventListener('load', arm, { once: true });
    return () => {
      events.forEach(ev => window.removeEventListener(ev, run));
      window.removeEventListener('load', arm);
      if (idle !== undefined && 'cancelIdleCallback' in window) window.cancelIdleCallback(idle as number);
      window.clearTimeout(idle);
    };
  }, []);
  return ready;
}

function PageLoader() {
  return (
    <div className="container py-8" aria-hidden="true">
      <div className="space-y-4">
        <div className="skeleton h-8 w-1/3" />
        <div className="skeleton h-56 rounded-xl" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[1, 2, 3, 4].map(i => <div key={i} className="skeleton h-48 rounded-xl" />)}
        </div>
      </div>
    </div>
  );
}

/**
 * New pages start at the top; Back/Forward restores the previous scroll position
 * (e.g. returning from a product to the same place in the shop grid).
 * Query-string changes on the same page (filters, sort) keep the position.
 *
 * The jump to the top is instant and happens before the new page is drawn. Google
 * Analytics' scroll listener answers that jump with the deepest point of the page
 * being left, measured against the height of the new one. A new page is short while
 * it loads, so nearly every product opened counted as "scrolled 90%". For a second
 * the page therefore keeps enough height; the visitor is at the top and sees nothing.
 */
function ScrollManager() {
  const location = useLocation();
  const navType = useNavigationType();
  const positions = useRef(new Map<string, number>());
  const prevPath = useRef(location.pathname);
  const deepest = useRef(0);

  useEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
  }, []);

  // Ad click ids live only on the landing URL, so grab them before any
  // navigation drops the query string. Runs on every location change because
  // an ad can land on any route, not just the home page.
  useEffect(() => {
    captureClickIds(location.search);
  }, [location.search]);

  useLayoutEffect(() => {
    const key = location.key;
    let raf = 0;
    const onScroll = () => {
      deepest.current = Math.max(deepest.current, window.scrollY);
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => positions.current.set(key, window.scrollY));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); };
  }, [location.key]);

  useLayoutEffect(() => {
    const pathChanged = prevPath.current !== location.pathname;
    prevPath.current = location.pathname;
    const left = deepest.current;
    if (pathChanged) deepest.current = 0;
    if (navType === 'POP') {
      const y = positions.current.get(location.key);
      if (y === undefined) return;
      let tries = 0;
      let timer = 0;
      const restore = () => {
        const reachable = document.documentElement.scrollHeight - window.innerHeight >= y;
        if (reachable || tries++ > 40) { window.scrollTo(0, y); return; }
        timer = window.setTimeout(restore, 50); // wait for lazy content to render
      };
      restore();
      return () => window.clearTimeout(timer);
    }
    if (!pathChanged) return;
    const page = document.documentElement;
    page.style.minHeight = `${(left + window.innerHeight) * 1.5}px`;
    window.scrollTo({ top: 0, behavior: 'instant' });
    const timer = window.setTimeout(() => { page.style.minHeight = ''; }, 1000);
    return () => { window.clearTimeout(timer); page.style.minHeight = ''; };
  }, [location, navType]);

  return null;
}

// Load settings from API on app mount (applies favicon, logo, pagination style etc.)
function useLoadSettings() {
  const loaded = useSiteSettingsStore((s) => s.loaded);
  useEffect(() => {
    if (!loaded) {
      import('./lib/siteSettings').then(m => {
        m.loadSiteSettingsFromApi().then(settings => {
          m.applyFavicon(settings.faviconUrl);
        }).catch(() => {});
      });
    }
  }, [loaded]);
}

/** `bare`: the checkout, with only the logo and the cart around it. One layout for both, so that TrackingScripts stays mounted between pages. */
function PublicLayout({ children, loader = <PageLoader />, bare = false }: { children: React.ReactNode; loader?: React.ReactNode; bare?: boolean }) {
  const { pathname } = useLocation();
  const deferred = useDeferredMount();
  return (
    <div className="flex min-h-screen flex-col overflow-x-clip">
      <TrackingScripts />
      {/* A printed page (the invoice on Track order) carries the page only, not the shop chrome. */}
      <div className="contents print:hidden">{bare ? <CheckoutHeader /> : <Header />}</div>
      {/* Full-viewport minimum keeps the footer below the fold while a page loads (no layout shift).
          The checkout has no footer: it is taller than the screen by itself, or a page that fits
          the screen would count as "scrolled 90%" (see index.html, #root). */}
      <main id="main-content" tabIndex={-1} className={bare ? 'flex min-h-[130dvh] flex-1 flex-col bg-white outline-none' : 'min-h-[100dvh] flex-1 outline-none'}>
        {/* One boundary per route: a crash in a page keeps the header, footer and
            navigation alive, and moving to another route resets it. */}
        <ErrorBoundary key={pathname}>
          <Suspense fallback={loader}>{children}</Suspense>
        </ErrorBoundary>
      </main>
      {!bare && (
        <div className="contents print:hidden">
          {/* Each late part has its own boundary; without one it holds back the whole layout.
              The footer's place is kept while it loads: below the fold, so nobody sees it, but a
              page that fits the screen would count as "scrolled 90%" (see index.html, #root). */}
          <Suspense fallback={<div className="min-h-[50dvh]" />}><Footer /></Suspense>
          <Suspense fallback={null}><MobileBottomNav /></Suspense>
          {deferred && <Suspense fallback={null}><MobileMenuDrawer /></Suspense>}
          {deferred && <Suspense fallback={null}><FloatingCart /></Suspense>}
          {deferred && <Suspense fallback={null}><WhatsAppButton /></Suspense>}
        </div>
      )}
    </div>
  );
}

/**
 * Resolve the admin entry for this page load. The path is never in this bundle:
 * we ask the backend whether the URL we are already on is the admin entry, and
 * mount the admin routes only if it says yes. Every other URL sees nothing.
 */
/**
 * Every storefront URL we already route. A path matching one of these cannot be
 * the admin entry, so it never probes the resolver and renders with no extra
 * round trip — ordinary browsing is completely unchanged.
 */
const PUBLIC_PATH_PREFIXES = [
  '/shop', '/product/', '/cart', '/checkout', '/track-order', '/contact', '/faq',
  '/order-confirmed', '/shipping-policy', '/return-policy', '/refund-policy', '/privacy-policy',
  '/login', '/profile', '/bkash/callback', '/terms', '/about', '/wishlist', '/compare', '/api/',
];

function isKnownPublicPath(pathname: string): boolean {
  if (pathname === '/') return true;
  return PUBLIC_PATH_PREFIXES.some((prefix) =>
    prefix.endsWith('/') ? pathname.startsWith(prefix) : pathname === prefix || pathname.startsWith(prefix + '/'));
}

function useAdminPath() {
  const [adminPath, setAdminPath] = useState(ADMIN_PATH);
  // Only an unrecognised URL can be the admin entry, and only that case waits.
  const [resolving, setResolving] = useState(() => !isKnownPublicPath(window.location.pathname));

  useEffect(() => {
    let cancelled = false;
    if (!resolving) return;
    void resolveAdminBase(window.location.pathname)
      .then((base) => {
        if (cancelled) return;
        if (base) setAdminPath(base);
      })
      .finally(() => { if (!cancelled) setResolving(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { adminPath, resolving };
}

function AppRoutes() {
  useLoadSettings();
  const { adminPath, resolving } = useAdminPath();

  return (
    <Routes>
      {/* Public routes */}
      <Route path="/" element={<PublicLayout><HomePage /></PublicLayout>} />
      <Route path="/shop" element={<PublicLayout><ShopPage /></PublicLayout>} />
      <Route path="/product/:slug" element={<PublicLayout loader={<ProductSkeleton />}><ProductPage /></PublicLayout>} />
      <Route path="/cart" element={<PublicLayout><CartPage /></PublicLayout>} />
      <Route path="/checkout" element={<PublicLayout bare><CheckoutPage /></PublicLayout>} />
      <Route path="/contact" element={<PublicLayout><ContactPage /></PublicLayout>} />
      <Route path="/faq" element={<PublicLayout><FAQPage /></PublicLayout>} />
      <Route path="/shipping-policy" element={<PublicLayout><ShippingPolicy /></PublicLayout>} />
      <Route path="/return-policy" element={<PublicLayout><ReturnPolicy /></PublicLayout>} />
      <Route path="/refund-policy" element={<PublicLayout><RefundPolicy /></PublicLayout>} />
      <Route path="/privacy-policy" element={<PublicLayout><PrivacyPolicy /></PublicLayout>} />
      <Route path="/terms" element={<PublicLayout><TermsPage /></PublicLayout>} />
      <Route path="/about" element={<PublicLayout><AboutPage /></PublicLayout>} />
      <Route path="/wishlist" element={<PublicLayout><WishlistPage /></PublicLayout>} />
      <Route path="/compare" element={<PublicLayout><ComparePage /></PublicLayout>} />
      <Route path="/bkash/callback" element={<PublicLayout><BkashCallback /></PublicLayout>} />
      <Route path="/order-confirmed" element={<PublicLayout><OrderConfirmation /></PublicLayout>} />
      <Route path="/track-order" element={<PublicLayout><TrackOrderPage /></PublicLayout>} />
      <Route path="/login" element={<PublicLayout><CustomerLoginPage /></PublicLayout>} />
      <Route path="/profile" element={<PublicLayout><CustomerProfilePage /></PublicLayout>} />

      {/* Admin routes — mounted ONLY when the entry path has been confirmed.
          Registering them with an empty base made `path=""` and `path="/login"`,
          which collided with the public routes and rendered the customer login
          page at "/". No confirmed path means no admin routes exist at all. */}
      {adminPath !== '' && (
      <>
      {/* Login lives at the entry path itself; the old /login suffix just
          redirects there so bookmarks land on the one short URL. */}
      <Route path={`${adminPath}/login`} element={<Navigate to={adminPath} replace />} />
      <Route path={`${adminPath}/forgot-password`} element={<AdminForgotPassword />} />
      <Route path={`${adminPath}/reset-password`} element={<AdminResetPassword />} />
      <Route path={adminPath} element={<AdminGuard loginFallback={<AdminLogin />}><AdminLayout /></AdminGuard>}>
        <Route index element={<AdminDashboard />} />
        <Route path="products" element={<AdminProducts />} />
        <Route path="orders" element={<AdminOrders />} />
        <Route path="categories" element={<AdminCategories />} />
        <Route path="coupons" element={<AdminCoupons />} />
        <Route path="courier" element={<AdminCourier />} />
        <Route path="fraud" element={<AdminFraudChecker />} />
        <Route path="order-guard" element={<AdminOrderGuard />} />
        <Route path="content" element={<AdminContent />} />
        <Route path="settings" element={<AdminSettings />} />
        <Route path="system-monitor" element={<AdminSystemMonitor />} />
        <Route path="system-logs" element={<AdminSystemLogs />} />
        <Route path="backups" element={<AdminBackups />} />
        <Route path="themes" element={<AdminThemes />} />
        <Route path="reviews" element={<AdminReviews />} />
        <Route path="subscribers" element={<AdminSubscribers />} />
        <Route path="payments" element={<AdminPayments />} />
        <Route path="money" element={<AdminMoney />} />
        <Route path="leads" element={<AdminLeads />} />
        <Route path="database" element={<AdminDatabase />} />
      </Route>
      </>
      )}

      {/* 404. While an unrecognised URL is still being checked against the admin
          entry, show a neutral blank rather than flashing "page not found" at
          someone who is about to land on a valid admin page. */}
      <Route
        path="*"
        element={resolving
          ? <div className="min-h-screen" aria-busy="true" />
          : <PublicLayout><NotFound /></PublicLayout>}
      />
    </Routes>
  );
}

function DeferredToasters() {
  const deferred = useDeferredMount();
  if (!deferred) return null;
  return (<>
    <Suspense fallback={null}><SonnerToaster position="top-center" /></Suspense>
    {/* The admin pages report through useToast(); without this they saved silently. */}
    <Suspense fallback={null}><Toaster /></Suspense>
  </>);
}

const App = () => (
  <ErrorBoundary>
    <HelmetProvider>
      <QueryClientProvider client={queryClient}>
        <CustomerAuthProvider>
          <CartProvider>
            <MobileMenuProvider>
                              <BrowserRouter>
                  <DeferredToasters />
                  <ScrollManager />
                  <Suspense fallback={<PageLoader />}>
                    <AppRoutes />
                  </Suspense>
                </BrowserRouter>
                          </MobileMenuProvider>
          </CartProvider>
        </CustomerAuthProvider>
      </QueryClientProvider>
    </HelmetProvider>
  </ErrorBoundary>
);

export default App;
