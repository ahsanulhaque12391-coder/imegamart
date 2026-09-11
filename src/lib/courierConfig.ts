import { authFetch } from '@/lib/apiFetch';

const COURIER_CONFIG_KEY = 'imegamart_courier_config';
const COURIER_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

export interface PathaoCredentials {
  clientId: string;
  clientSecret: string;
  username: string;
  password: string;
  baseUrl: string;
  enabled: boolean;
}

export interface SteadfastCredentials {
  apiKey: string;
  secretKey: string;
  baseUrl: string;
  enabled: boolean;
}

export interface RedXCredentials {
  apiToken: string;
  storeId: string;
  baseUrl: string;
  enabled: boolean;
}

export interface CourierConfig {
  pathao: PathaoCredentials;
  steadfast: SteadfastCredentials;
  redx: RedXCredentials;
  defaultCourier: 'pathao' | 'steadfast' | 'redx' | 'none';
}

const defaults: CourierConfig = {
  pathao: {
    clientId: '', clientSecret: '', username: '', password: '',
    baseUrl: 'https://api-hermes.pathao.com/aladdin/api/v1', enabled: false,
  },
  steadfast: {
    apiKey: '', secretKey: '',
    baseUrl: 'https://portal.packzy.com/api/v1', enabled: false,
  },
  redx: {
    apiToken: '', storeId: '',
    baseUrl: 'https://openapi.redx.com.bd/v1.0.0-beta', enabled: false,
  },
  defaultCourier: 'none',
};

// In-memory cache
let _cachedConfig: CourierConfig | null = null;
let _cacheTime = 0;

interface RawCourierEntry {
  credentials?: Record<string, string | undefined>;
  enabled?: boolean | number;
  is_default?: boolean | number;
}
interface RawCourierApiResponse {
  pathao?: RawCourierEntry;
  steadfast?: RawCourierEntry;
  redx?: RawCourierEntry;
}

function mapApiToConfig(data: unknown): CourierConfig {
  const d = (data || {}) as RawCourierApiResponse;
  const config = { ...defaults };

  if (d.pathao) {
    const p = d.pathao;
    config.pathao = {
      clientId: p.credentials?.client_id || '',
      clientSecret: p.credentials?.client_secret || '',
      username: p.credentials?.username || '',
      password: p.credentials?.password || '',
      baseUrl: p.credentials?.base_url || defaults.pathao.baseUrl,
      enabled: !!p.enabled,
    };
    if (p.is_default) config.defaultCourier = 'pathao';
  }
  if (d.steadfast) {
    const s = d.steadfast;
    config.steadfast = {
      apiKey: s.credentials?.api_key || '',
      secretKey: s.credentials?.secret_key || '',
      baseUrl: s.credentials?.base_url || defaults.steadfast.baseUrl,
      enabled: !!s.enabled,
    };
    if (s.is_default) config.defaultCourier = 'steadfast';
  }
  if (d.redx) {
    const r = d.redx;
    config.redx = {
      apiToken: r.credentials?.api_token || '',
      storeId: r.credentials?.store_id || '',
      baseUrl: r.credentials?.base_url || defaults.redx.baseUrl,
      enabled: !!r.enabled,
    };
    if (r.is_default) config.defaultCourier = 'redx';
  }
  
  return config;
}

/**
 * Synchronous getter — returns cached config or localStorage fallback.
 * Use fetchCourierConfig() to get fresh data from the API.
 */
export function getCourierConfig(): CourierConfig {
  if (_cachedConfig && (Date.now() - _cacheTime < COURIER_CACHE_TTL)) {
    return _cachedConfig;
  }
  try {
    const data = localStorage.getItem(COURIER_CONFIG_KEY);
    if (data) return JSON.parse(data);
  } catch (e) { console.error('[App] Error:', e); }
  return defaults;
}

/**
 * Fetch courier config from backend API and cache it.
 */
export async function fetchCourierConfig(): Promise<CourierConfig> {
  try {
    const res = await authFetch('/api/courier/courier.php');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    
    const json = await res.json();
    if (json.success && json.data) {
      const config = mapApiToConfig(json.data);
      _cachedConfig = config;
      _cacheTime = Date.now();
      // Also save to localStorage as fallback
      localStorage.setItem(COURIER_CONFIG_KEY, JSON.stringify(config));
      return config;
    }
  } catch {
    // Fallback to localStorage
  }
  return getCourierConfig();
}

/**
 * Save courier config — kept for backward compatibility but now just updates cache.
 * Actual saving happens via the courier.php API in AdminCourier page.
 */
export function saveCourierConfig(config: CourierConfig) {
  _cachedConfig = config;
  _cacheTime = Date.now();
  localStorage.setItem(COURIER_CONFIG_KEY, JSON.stringify(config));
}

/**
 * Invalidate cache to force re-fetch
 */
export function invalidateCourierCache() {
  _cachedConfig = null;
  _cacheTime = 0;
}
