/**
 * Tracking configuration — PUBLIC IDs only.
 * Access tokens are NEVER stored client-side; they live in DB and are read by PHP only.
 */

const TRACKING_KEY = 'imegamart_tracking';
const API_BASE = import.meta.env.VITE_API_URL || '';

export interface TrackingConfig {
  fbPixelId: string;
  fbPixelEnabled: boolean;
  fbDomainVerification: string;
  fbTestEventCode: string;
  gtmId: string;
  gtmEnabled: boolean;
  gtmServerUrl: string; // Server-side GTM container URL
  ga4Id: string;
  ga4Enabled: boolean;
  tiktokPixelId: string;
  tiktokPixelEnabled: boolean;
  clarityId: string;
  clarityEnabled: boolean;
}

/** Fields that admin can set (tokens saved to DB only, never returned to frontend) */
export interface TrackingConfigAdmin extends TrackingConfig {
  fbAccessToken: string;
  tiktokAccessToken: string;
  ga4ApiSecret: string;
}

const defaults: TrackingConfig = {
  fbPixelId: '',
  fbPixelEnabled: false,
  fbDomainVerification: '',
  fbTestEventCode: '',
  gtmId: '',
  gtmEnabled: false,
  gtmServerUrl: '',
  ga4Id: '',
  ga4Enabled: false,
  tiktokPixelId: '',
  tiktokPixelEnabled: false,
  clarityId: '',
  clarityEnabled: false,
};

export const adminDefaults: TrackingConfigAdmin = {
  ...defaults,
  fbAccessToken: '',
  tiktokAccessToken: '',
  ga4ApiSecret: '',
};

/** Read public tracking config from localStorage cache */
export function getTrackingConfig(): TrackingConfig {
  try {
    const data = localStorage.getItem(TRACKING_KEY);
    return data ? { ...defaults, ...JSON.parse(data) } : defaults;
  } catch {
    return defaults;
  }
}

/** Save public config to localStorage (cache only) */
export function saveTrackingConfig(config: TrackingConfig): void {
  const safe: TrackingConfig = {
    fbPixelId: config.fbPixelId,
    fbPixelEnabled: config.fbPixelEnabled,
    fbDomainVerification: config.fbDomainVerification,
    fbTestEventCode: config.fbTestEventCode,
    gtmId: config.gtmId,
    gtmEnabled: config.gtmEnabled,
    gtmServerUrl: config.gtmServerUrl || '',
    ga4Id: config.ga4Id,
    ga4Enabled: config.ga4Enabled,
    tiktokPixelId: config.tiktokPixelId,
    tiktokPixelEnabled: config.tiktokPixelEnabled,
    clarityId: config.clarityId || '',
    clarityEnabled: !!config.clarityEnabled,
  };
  localStorage.setItem(TRACKING_KEY, JSON.stringify(safe));
}

let configRequest: Promise<TrackingConfig> | null = null;

/** Load public tracking config from dedicated API (no tokens returned); one request per page load. */
export function loadTrackingConfigFromApi(): Promise<TrackingConfig> {
  return (configRequest ??= fetchTrackingConfig());
}

/**
 * The config, waiting for the API on a first visit. Events fired before it arrives
 * (a product page opened straight from an ad) were otherwise dropped from CAPI.
 */
export async function trackingConfigReady(): Promise<TrackingConfig> {
  const cached = getTrackingConfig();
  return cached.fbPixelId || cached.tiktokPixelId ? cached : loadTrackingConfigFromApi();
}

async function fetchTrackingConfig(): Promise<TrackingConfig> {
  try {
    const res = await fetch(`${API_BASE}/api/tracking-config.php`);
    if (res.ok) {
      const data = await res.json();
      const merged = { ...defaults, ...data };
      saveTrackingConfig(merged);
      return merged;
    }
  } catch {
    // API unavailable — use cache
  }
  return getTrackingConfig();
}

/** Admin: persist full config (including tokens) to backend DB */
export async function persistTrackingConfig(config: TrackingConfigAdmin): Promise<void> {
  // Save public fields to localStorage (no tokens)
  saveTrackingConfig(config);

  // Save full config (with tokens) to DB via settings API
  const { saveSetting } = await import('@/services/api');
  await saveSetting('tracking_config', config);
}

/** Admin: load full config including tokens (for admin form only) */
export async function loadTrackingConfigForAdmin(): Promise<TrackingConfigAdmin> {
  try {
    // The public settings list is cached for minutes; loading the form from it
    // and saving wrote those stale values back over newer ones.
    const { getAdminSetting } = await import('@/services/api');
    const tracking = await getAdminSetting<TrackingConfigAdmin | string>('tracking_config');
    if (tracking) {
      const parsed = typeof tracking === 'string' ? JSON.parse(tracking) : tracking;
      return { ...adminDefaults, ...parsed };
    }
  } catch {
    // fallback
  }
  return { ...adminDefaults, ...getTrackingConfig() };
}
