import { create } from 'zustand';
import { getSettings, saveSetting } from '@/services/api';
import type { PaginationStyle } from '@/components/product/ProductGrid';
import { OFFERS_PATH, storeLink } from './storeLinks';

const SETTINGS_KEY = 'imegamart_site_settings';

export interface PaymentSettings {
  /** @deprecated One number shared by bKash and Nagad. Migrated into the per-wallet numbers below. */
  paymentNumber: string;
  /** Receiving numbers, one per wallet. Blank means "not configured" — the wallet is hidden at checkout. */
  bkashNumber: string;
  nagadNumber: string;
  rocketNumber: string;
  upayNumber: string;
  bkashChargePercent: number;
  nagadChargeFlat: number;
  rocketChargePercent: number;
  /** upay's transfer charge passed on to the customer, in %. 0 until the shop sets it. */
  upayChargePercent: number;
}

export interface HeaderLogoSettings {
  /** Logo height in pixels on mobile (default 44) */
  heightMobile: number;
  /** Logo height in pixels on desktop (default 48) */
  heightDesktop: number;
  /** Vertical padding inside header in pixels (default 0) */
  paddingY: number;
  /** Max width in pixels on mobile (default 180) */
  maxWidthMobile: number;
  /** Max width in pixels on desktop (default 220) */
  maxWidthDesktop: number;
}

export interface HeroOverlaySettings {
  enabled: boolean;
  blurLevel: 'none' | 'sm' | 'md' | 'lg' | 'xl';
  bgOpacity: number; // 0-50
}

export type SectionFilterType = 'featured' | 'trending' | 'bestSeller' | 'newArrival' | 'flashSale' | 'all';

/** Pagination behaviour for a single home section's grid */
export type SectionPaginationMode = 'loadmore' | 'numbered' | 'none';

export interface HomeSectionConfig {
  id: string;
  title: string;
  icon: string; // lucide icon name
  filter: SectionFilterType;
  /** Optional category slug filter — overrides `filter` when set */
  categorySlug?: string;
  visible: boolean;
  scrollable: boolean;
  sortOrder: number;
  /** Total cap on how many products this section may render (default unlimited / scroll: 20) */
  productCount?: number;
  /** Initial visible count for grid mode (default = colsDesktop, e.g. 6) */
  initialCount?: number;
  /** How many additional products to load each time "Load More" is clicked (default 4) */
  loadMoreCount?: number;
  /** Grid mode pagination behaviour (default 'loadmore') */
  paginationMode?: SectionPaginationMode;
  /** Columns at each breakpoint (defaults: 2 / 3 / 6) */
  colsMobile?: 1 | 2;
  colsTablet?: 2 | 3 | 4;
  colsDesktop?: 3 | 4 | 5 | 6;
  /** Show the "Show All" link in the section header (default true) */
  showAllButton?: boolean;
}

export interface HeroTileSettings {
  enabled: boolean;
  title: string;
  subtitle: string;
  link: string;
  /** Optional tile artwork (1200×635). When set it fills the tile and the
   *  title/subtitle overlay it; blank keeps the plain colour tile. */
  image: string;
  /** red = brand gradient, navy = dark, pink = pale pink */
  tone: 'red' | 'navy' | 'pink';
}

export interface HotOfferSettings {
  enabled: boolean;
  /** Blank = use the built-in translated label */
  label: string;
  link: string;
}

export type SocialPlatform = 'facebook' | 'instagram' | 'youtube';

export interface SocialLink {
  platform: SocialPlatform;
  url: string;
  enabled: boolean;
}

export interface SiteSettings {
  siteName: string;
  siteTagline: string;
  logoUrl: string;
  faviconUrl: string;
  categoryImages: Record<string, string>;
  payment: PaymentSettings;
  whatsappUrl: string;
  whatsappEnabled: boolean;
  heroOverlay: HeroOverlaySettings;
  heroTiles: [HeroTileSettings, HeroTileSettings];
  hotOffer: HotOfferSettings;
  googleSheetWebhookUrl: string;
  homeSections: HomeSectionConfig[];
  paginationStyle: PaginationStyle;
  headerLogo: HeaderLogoSettings;
  socialLinks: SocialLink[];
  /** @deprecated The admin path now comes from ADMIN_LOGIN_PATH in the private .env.
   *  Kept only so older saved settings still parse; it is no longer read. */
  adminPath?: string;
}

const defaultHeroOverlay: HeroOverlaySettings = {
  enabled: true,
  blurLevel: 'sm',
  bgOpacity: 20,
};

const defaultHeroTiles: [HeroTileSettings, HeroTileSettings] = [
  { enabled: true, title: 'Cash on Delivery', subtitle: 'সারাদেশে হোম ডেলিভারি', link: '/shop', image: '', tone: 'red' },
  { enabled: true, title: 'Track Your Order', subtitle: 'অর্ডার ট্র্যাক করুন', link: '/track-order', image: '', tone: 'navy' },
];

const defaultHotOffer: HotOfferSettings = { enabled: true, label: '', link: OFFERS_PATH };

const defaultHeaderLogo: HeaderLogoSettings = {
  heightMobile: 44,
  heightDesktop: 48,
  paddingY: 0,
  maxWidthMobile: 180,
  maxWidthDesktop: 220,
};

export const defaultHomeSections: HomeSectionConfig[] = [
  { id: 'featured', title: '⭐ Featured products', icon: 'Star', filter: 'featured', visible: true, scrollable: true, sortOrder: 1 },
  { id: 'trending', title: '🔥 Trending', icon: 'TrendingUp', filter: 'trending', visible: true, scrollable: true, sortOrder: 2 },
  { id: 'bestSeller', title: '🏆 Best sellers', icon: 'Award', filter: 'bestSeller', visible: true, scrollable: true, sortOrder: 3 },
  { id: 'newArrival', title: '🆕 New arrivals', icon: 'Sparkles', filter: 'newArrival', visible: true, scrollable: true, sortOrder: 4 },
];

const defaults: SiteSettings = {
  siteName: 'I Mega Mart',
  siteTagline: 'I Mega Mart Administration',
  logoUrl: '/brand/imm-logo-horizontal.svg',
  faviconUrl: '/favicon.png',
  categoryImages: {},
  payment: {
    paymentNumber: '',
    bkashNumber: '',
    nagadNumber: '',
    rocketNumber: '',
    upayNumber: '',
    bkashChargePercent: 1.49,
    nagadChargeFlat: 11.49,
    rocketChargePercent: 1.8,
    upayChargePercent: 0,
  },
  whatsappUrl: 'https://wa.me/8801700000000',
  whatsappEnabled: true,
  heroOverlay: defaultHeroOverlay,
  heroTiles: defaultHeroTiles,
  hotOffer: defaultHotOffer,
  googleSheetWebhookUrl: '',
  homeSections: defaultHomeSections,
  paginationStyle: 'numbered',
  headerLogo: defaultHeaderLogo,
  socialLinks: [
    { platform: 'facebook', url: '', enabled: false },
    { platform: 'instagram', url: '', enabled: false },
    { platform: 'youtube', url: '', enabled: false },
  ],
};

function normalizeAssetUrl(url: unknown): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('/') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }
  return `/${trimmed.replace(/^\.\//, '')}`;
}

/**
 * Older installs saved one `paymentNumber` used for both bKash and Nagad.
 * Carry it into the per-wallet fields so an upgrade never blanks a live number.
 */
function migratePayment(raw?: Partial<PaymentSettings>): PaymentSettings {
  const merged = { ...defaults.payment, ...(raw || {}) };
  const legacy = (merged.paymentNumber || '').trim();
  if (legacy) {
    if (!merged.bkashNumber.trim()) merged.bkashNumber = legacy;
    if (!merged.nagadNumber.trim()) merged.nagadNumber = legacy;
  }
  return merged;
}

function normalizeSettings(raw?: Partial<SiteSettings>): SiteSettings {
  return {
    ...defaults,
    ...raw,
    logoUrl: normalizeAssetUrl(raw?.logoUrl),
    faviconUrl: normalizeAssetUrl(raw?.faviconUrl),
    payment: migratePayment(raw?.payment),
    heroOverlay: { ...defaultHeroOverlay, ...(raw?.heroOverlay || {}) },
    heroTiles: [0, 1].map((i) => { const tile = { ...defaultHeroTiles[i], ...((raw?.heroTiles as HeroTileSettings[] | undefined)?.[i] || {}) }; return { ...tile, image: normalizeAssetUrl(tile.image) }; }) as [HeroTileSettings, HeroTileSettings],
    hotOffer: { ...defaultHotOffer, ...(raw?.hotOffer || {}), link: storeLink(raw?.hotOffer?.link?.trim() || OFFERS_PATH) },
    headerLogo: { ...defaultHeaderLogo, ...((raw?.headerLogo as Partial<HeaderLogoSettings>) || {}) },
    homeSections: raw?.homeSections?.length ? raw.homeSections : defaultHomeSections,
    socialLinks: Array.isArray(raw?.socialLinks) ? raw!.socialLinks! : defaults.socialLinks,
  };
}

function readFromStorage(): SiteSettings {
  try {
    const data = localStorage.getItem(SETTINGS_KEY);
    if (!data) return defaults;
    const parsed = JSON.parse(data);
    return normalizeSettings(parsed);
  } catch {
    return defaults;
  }
}

// ── Zustand store for reactive settings ──
interface SiteSettingsStore {
  settings: SiteSettings;
  loaded: boolean;
  setSettings: (s: SiteSettings) => void;
}

export const useSiteSettingsStore = create<SiteSettingsStore>((set) => ({
  settings: readFromStorage(),
  loaded: false,
  setSettings: (s) => {
    set({ settings: s, loaded: true });
    // The copy for the next visit does not hold this one up.
    setTimeout(() => {
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* storage full or closed: the server is asked every time anyway */ }
    });
  },
}));

/** Hook to get reactive site settings */
export function useSiteSettings(): SiteSettings {
  return useSiteSettingsStore((s) => s.settings);
}

/** Legacy non-reactive getter (for non-component code) */
export function getSiteSettings(): SiteSettings {
  return useSiteSettingsStore.getState().settings;
}

export function saveSiteSettings(settings: SiteSettings) {
  useSiteSettingsStore.getState().setSettings(settings);
}

/** Load settings from backend API and update store + localStorage */
export async function loadSiteSettingsFromApi(): Promise<SiteSettings> {
  try {
    const remote = await getSettings();
    const branding = remote.site_branding;
    if (branding) {
      const parsed = typeof branding === 'string' ? JSON.parse(branding) : branding;
      const merged = normalizeSettings(parsed);
      useSiteSettingsStore.getState().setSettings(merged);
      return merged;
    }
  } catch {
    // API unavailable — use local cache
  }
  return getSiteSettings();
}

/** Persist settings to both store and backend API */
export async function persistSiteSettings(settings: SiteSettings): Promise<void> {
  // Optimistic for a snappy admin UI, but rolled back when the API refuses
  // (expired session, network): the layout must not LOOK saved when it is not.
  const previous = useSiteSettingsStore.getState().settings;
  useSiteSettingsStore.getState().setSettings(settings);
  try {
    await saveSetting('site_branding', settings);
  } catch (err) {
    useSiteSettingsStore.getState().setSettings(previous);
    throw err;
  }
}

function getFaviconType(url: string) {
  const cleanUrl = url.split('?')[0].split('#')[0].toLowerCase();
  return cleanUrl.endsWith('.png')
    ? 'image/png'
    : cleanUrl.endsWith('.svg')
      ? 'image/svg+xml'
      : cleanUrl.endsWith('.jpg') || cleanUrl.endsWith('.jpeg')
        ? 'image/jpeg'
        : 'image/x-icon';
}

/**
 * Replace ONLY the dynamic favicon link (data: or admin-uploaded), keeping
 * static /favicon.ico and apple-touch-icon entries from index.html intact so
 * browsers and crawlers always have a working fallback.
 */
function replaceFaviconLinks(href: string, type: string) {
  document
    .querySelectorAll<HTMLLinkElement>('link[data-dynamic-favicon="true"]')
    .forEach((el) => el.remove());

  const link = document.createElement('link');
  link.rel = 'icon';
  link.href = href;
  link.type = type;
  link.setAttribute('data-dynamic-favicon', 'true');
  document.head.appendChild(link);
}

async function createSquareFavicon(url: string): Promise<{ href: string; type: string }> {
  const fallback = { href: url, type: getFaviconType(url) };

  if (typeof window === 'undefined') return fallback;

  return new Promise((resolve) => {
    const image = new Image();
    image.decoding = 'async';

    if (/^https?:/i.test(url)) {
      image.crossOrigin = 'anonymous';
    }

    image.onload = () => {
      try {
        const sourceWidth = image.naturalWidth || image.width || 192;
        const sourceHeight = image.naturalHeight || image.height || 192;
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');

        if (!context) {
          resolve(fallback);
          return;
        }

        const size = 192;
        const padding = Math.round(size * 0.1);
        const available = size - padding * 2;
        const scale = Math.min(available / sourceWidth, available / sourceHeight);
        const drawWidth = Math.max(1, Math.round(sourceWidth * scale));
        const drawHeight = Math.max(1, Math.round(sourceHeight * scale));

        canvas.width = size;
        canvas.height = size;
        context.clearRect(0, 0, size, size);
        context.drawImage(image, (size - drawWidth) / 2, (size - drawHeight) / 2, drawWidth, drawHeight);

        resolve({ href: canvas.toDataURL('image/png'), type: 'image/png' });
      } catch {
        resolve(fallback);
      }
    };

    image.onerror = () => resolve(fallback);
    image.src = url;
  });
}

let latestFaviconUrl = '';

export function applyFavicon(url?: string) {
  const faviconUrl = normalizeAssetUrl(url || getSiteSettings().faviconUrl);
  if (!faviconUrl || typeof document === 'undefined') return;

  latestFaviconUrl = faviconUrl;
  // The default icon is already declared in index.html; drawing it again through
  // a canvas downloaded the same file a second time on every page load.
  try {
    const staticIcon = document.querySelector<HTMLLinkElement>('link[rel="icon"]:not([data-dynamic-favicon])');
    if (staticIcon && new URL(staticIcon.href, location.href).pathname === new URL(faviconUrl, location.href).pathname) {
      document.querySelectorAll('link[data-dynamic-favicon="true"]').forEach((el) => el.remove());
      return;
    }
  } catch { /* unusual URL: fall through to the normal path */ }
  const fallback = { href: faviconUrl, type: getFaviconType(faviconUrl) };

  void createSquareFavicon(faviconUrl)
    .catch(() => fallback)
    .then(({ href, type }) => {
      if (latestFaviconUrl !== faviconUrl) return;
      replaceFaviconLinks(href, type);
    });
}
