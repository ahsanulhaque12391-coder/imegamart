import { getCourierConfig } from './courierConfig';

/**
 * Pathao Courier Merchant API Integration
 * 
 * Auth: OAuth2 Password Grant → Bearer token
 * Staging: https://hermes-api.p-stageenv.xyz/aladdin/api/v1
 * Production: https://api-hermes.pathao.com/aladdin/api/v1
 * 
 * Token response format: { access_token, refresh_token, token_type, expires_in }
 * 
 * CORS Note: Direct browser calls may be blocked by CORS.
 * For production, route through a backend/edge function.
 */

const TOKEN_KEY = 'imegamart_pathao_token';

interface PathaoToken {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

/**
 * Read token from sessionStorage with expiry validation.
 * Also migrates any legacy token previously stored in localStorage,
 * then removes the localStorage copy so the OAuth token is no longer
 * persisted across browser sessions.
 */
function getStoredToken(): PathaoToken | null {
  try {
    let raw: string | null = null;
    if (typeof sessionStorage !== 'undefined') {
      raw = sessionStorage.getItem(TOKEN_KEY);
    }

    // Legacy migration: previous versions stored the token in localStorage.
    // Move it into sessionStorage once, then purge from localStorage.
    if (!raw && typeof localStorage !== 'undefined') {
      const legacy = localStorage.getItem(TOKEN_KEY);
      if (legacy) {
        try {
          if (typeof sessionStorage !== 'undefined') {
            sessionStorage.setItem(TOKEN_KEY, legacy);
          }
          raw = legacy;
        } catch {
          /* sessionStorage write failed — still try to use legacy value */
          raw = legacy;
        }
        try { localStorage.removeItem(TOKEN_KEY); } catch { /* noop */ }
      }
    }

    if (!raw) return null;
    const parsed = JSON.parse(raw) as PathaoToken;

    // Defense-in-depth: validate shape and expiry on every read.
    if (
      !parsed ||
      typeof parsed.accessToken !== 'string' ||
      typeof parsed.expiresAt !== 'number' ||
      Number.isNaN(parsed.expiresAt)
    ) {
      clearToken();
      return null;
    }

    // If already past expiry, drop it so callers fall through to refresh/issue.
    if (Date.now() >= parsed.expiresAt) {
      // Keep refreshToken-bearing tokens around so the refresh flow can use them.
      if (!parsed.refreshToken) {
        clearToken();
        return null;
      }
    }

    return parsed;
  } catch {
    return null;
  }
}

function storeToken(token: PathaoToken) {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(TOKEN_KEY, JSON.stringify(token));
    }
  } catch {
    /* storage quota or disabled — token simply won't persist */
  }
}

function clearToken() {
  try { if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(TOKEN_KEY); } catch { /* noop */ }
  // Also clear any lingering legacy copy.
  try { if (typeof localStorage !== 'undefined') localStorage.removeItem(TOKEN_KEY); } catch { /* noop */ }
}

function getBaseUrl(): string {
  const config = getCourierConfig().pathao;
  return config.baseUrl?.trim() || 'https://api-hermes.pathao.com/aladdin/api/v1';
}

/**
 * Issue a new access token using password grant
 */
async function issueToken(): Promise<PathaoToken> {
  const config = getCourierConfig().pathao;

  if (!config.clientId?.trim()) throw new Error('Pathao client ID is not set');
  if (!config.clientSecret?.trim()) throw new Error('Pathao client secret is not set');
  if (!config.username?.trim()) throw new Error('Pathao username is not set');
  if (!config.password?.trim()) throw new Error('Pathao password is not set');

  const res = await fetch(`${getBaseUrl()}/issue-token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    body: JSON.stringify({
      client_id: config.clientId.trim(),
      client_secret: config.clientSecret.trim(),
      username: config.username.trim(),
      password: config.password.trim(),
      grant_type: 'password',
    }),
  });

  if (!res.ok) {
    let errMsg: string;
    try {
      const errData = await res.json();
      errMsg = errData.message || errData.error || JSON.stringify(errData);
    } catch {
      errMsg = `HTTP ${res.status}`;
    }
    throw new Error(`Pathao Auth Failed (${res.status}): ${errMsg}`);
  }

  const data = await res.json();

  // Pathao returns: { access_token, refresh_token, token_type, expires_in }
  if (!data.access_token) {
    throw new Error('No access_token in the Pathao token response');
  }

  const token: PathaoToken = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || '',
    // Subtract 60s buffer so we refresh before actual expiry
    expiresAt: Date.now() + ((data.expires_in || 3600) - 60) * 1000,
  };

  storeToken(token);
  return token;
}

/**
 * Refresh an expired access token
 */
async function refreshAccessToken(refreshToken: string): Promise<PathaoToken> {
  const config = getCourierConfig().pathao;

  const res = await fetch(`${getBaseUrl()}/issue-token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    body: JSON.stringify({
      client_id: config.clientId?.trim(),
      client_secret: config.clientSecret?.trim(),
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  if (!res.ok) {
    // If refresh fails, clear stored token and re-issue
    clearToken();
    return issueToken();
  }

  const data = await res.json();

  if (!data.access_token) {
    clearToken();
    return issueToken();
  }

  const token: PathaoToken = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || refreshToken,
    expiresAt: Date.now() + ((data.expires_in || 3600) - 60) * 1000,
  };

  storeToken(token);
  return token;
}

/**
 * Get a valid access token (auto-refresh if expired)
 */
export async function getPathaoToken(): Promise<string> {
  const stored = getStoredToken();

  if (stored) {
    // Token is still valid
    if (Date.now() < stored.expiresAt) {
      return stored.accessToken;
    }

    // Token expired — try refresh
    if (stored.refreshToken) {
      try {
        const refreshed = await refreshAccessToken(stored.refreshToken);
        return refreshed.accessToken;
      } catch {
        // Refresh failed, fall through to re-issue
      }
    }
  }

  // No token or refresh failed — issue new token
  const newToken = await issueToken();
  return newToken.accessToken;
}

/**
 * Internal fetch wrapper with auto-auth and retry
 */
async function pathaoFetch(endpoint: string, options: RequestInit = {}, retried = false): Promise<unknown> {
  const token = await getPathaoToken();

  const res = await fetch(`${getBaseUrl()}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'Authorization': `Bearer ${token}`,
      ...options.headers,
    },
  });

  // If 401, token might be invalid — retry once with fresh token
  if (res.status === 401 && !retried) {
    clearToken();
    return pathaoFetch(endpoint, options, true);
  }

  if (!res.ok) {
    let errMsg: string;
    try {
      const errData = await res.json();
      errMsg = errData.message || errData.error || JSON.stringify(errData);
    } catch {
      errMsg = `HTTP ${res.status}`;
    }
    throw new Error(`Pathao API Error (${res.status}): ${errMsg}`);
  }

  return res.json();
}

// ─── API Methods ───

/**
 * Get merchant stores
 * GET /stores
 */
export async function pathaoGetStores() {
  return pathaoFetch('/stores');
}

/**
 * Get city list
 * GET /countries/1/city-list
 */
export async function pathaoGetCities() {
  return pathaoFetch('/countries/1/city-list');
}

/**
 * Get zones by city
 * GET /cities/{city_id}/zone-list
 */
export async function pathaoGetZones(cityId: number) {
  if (!cityId) throw new Error('City ID is required');
  return pathaoFetch(`/cities/${cityId}/zone-list`);
}

/**
 * Get areas by zone
 * GET /zones/{zone_id}/area-list
 */
export async function pathaoGetAreas(zoneId: number) {
  if (!zoneId) throw new Error('Zone ID is required');
  return pathaoFetch(`/zones/${zoneId}/area-list`);
}

/**
 * Calculate delivery price
 * POST /merchant/price-plan
 * 
 * item_type: 2 = Parcel
 * delivery_type: 48 = Normal, 12 = On Demand (Dhaka only)
 */
export async function pathaoPriceCalc(params: {
  store_id: number;
  item_type: number;
  delivery_type: number;
  item_weight: number;
  recipient_city: number;
  recipient_zone: number;
}) {
  return pathaoFetch('/merchant/price-plan', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

/**
 * Create a delivery order
 * POST /orders
 */
export async function pathaoCreateOrder(params: {
  store_id: number;
  merchant_order_id: string;
  recipient_name: string;
  recipient_phone: string;
  recipient_address: string;
  recipient_city: number;
  recipient_zone: number;
  recipient_area?: number;
  delivery_type: number;
  item_type: number;
  item_quantity: number;
  item_weight: number;
  amount_to_collect: number;
  special_instruction?: string;
  item_description?: string;
}) {
  // Validate required fields
  if (!params.store_id) throw new Error('Store ID is required');
  if (!params.merchant_order_id?.trim()) throw new Error('Order ID is required');
  if (!params.recipient_name?.trim()) throw new Error('Recipient name is required');
  if (!params.recipient_phone?.trim()) throw new Error('Recipient phone is required');
  if (!params.recipient_address?.trim()) throw new Error('Recipient address is required');
  if (!params.recipient_city) throw new Error('Recipient city is required');
  if (!params.recipient_zone) throw new Error('Recipient zone is required');

  return pathaoFetch('/orders', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

/**
 * Get order details by consignment ID
 * GET /orders/{consignment_id}
 */
export async function pathaoTrackOrder(consignmentId: string) {
  if (!consignmentId?.trim()) throw new Error('Consignment ID is required');
  return pathaoFetch(`/orders/${consignmentId.trim()}`);
}

/**
 * Clear stored Pathao token (for logout/re-auth)
 */
export function clearPathaoToken() {
  clearToken();
}
