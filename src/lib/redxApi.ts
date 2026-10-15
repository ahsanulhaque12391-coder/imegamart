import { getCourierConfig } from './courierConfig';

/**
 * RedX Courier API Integration
 * Docs: https://redx.com.bd/developer-api
 * 
 * Authentication: API-ACCESS-TOKEN: Bearer {token}
 * Base URL: https://openapi.redx.com.bd/v1.0.0-beta
 * 
 * CORS Note: Direct browser calls may be blocked by CORS.
 * For production, route through a backend/edge function.
 */

async function redxFetch(endpoint: string, options: RequestInit = {}) {
  const config = getCourierConfig().redx;
  if (!config.apiToken?.trim()) {
    throw new Error('RedX API token is not set');
  }

  const baseUrl = config.baseUrl?.trim() || 'https://openapi.redx.com.bd/v1.0.0-beta';

  const res = await fetch(`${baseUrl}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'API-ACCESS-TOKEN': `Bearer ${config.apiToken.trim()}`,
      ...options.headers,
    },
  });

  if (!res.ok) {
    let errMsg: string;
    try {
      const errData = await res.json();
      errMsg = errData.message || JSON.stringify(errData);
    } catch {
      errMsg = await res.text().catch(() => `HTTP ${res.status}`);
    }
    throw new Error(`RedX API Error (${res.status}): ${errMsg}`);
  }

  return res.json();
}

// ─── API Methods ───

/**
 * Create a parcel delivery order
 * POST /parcel
 */
export async function redxCreateOrder(params: {
  customer_name: string;
  customer_phone: string;
  delivery_area: string;
  delivery_area_id?: number;
  delivery_address: string;
  merchant_invoice_id?: string;
  cash_collection_amount: number;
  parcel_weight?: number;
  instruction?: string;
  value?: number;
  pickup_store_id?: number;
}) {
  if (!params.customer_name?.trim()) throw new Error('Customer name is required');
  if (!params.customer_phone?.trim()) throw new Error('Customer phone is required');
  if (!params.delivery_address?.trim()) throw new Error('Delivery address is required');

  const phone = params.customer_phone.replace(/\s+/g, '');
  if (!/^01[3-9]\d{8}$/.test(phone)) {
    throw new Error('Enter a valid Bangladeshi phone number (01XXXXXXXXX)');
  }

  return redxFetch('/parcel', {
    method: 'POST',
    body: JSON.stringify({
      ...params,
      customer_phone: phone,
      customer_address: params.delivery_address,
    }),
  });
}

/**
 * Track parcel by tracking ID
 * GET /parcel/track/{tracking_id}
 */
export async function redxTrackParcel(trackingId: string) {
  if (!trackingId?.trim()) throw new Error('Tracking ID is required');
  return redxFetch(`/parcel/track/${trackingId.trim()}`);
}

/**
 * Get parcel details
 * GET /parcel/details/{tracking_id}
 */
export async function redxGetParcelDetails(trackingId: string) {
  if (!trackingId?.trim()) throw new Error('Tracking ID is required');
  return redxFetch(`/parcel/details/${trackingId.trim()}`);
}

/**
 * Get pickup stores
 * GET /pickup/stores
 */
export async function redxGetStores() {
  return redxFetch('/pickup/stores');
}

/**
 * Search delivery areas
 * GET /areas?search={term}
 */
export async function redxGetAreas(searchTerm: string = '') {
  return redxFetch(`/areas?search=${encodeURIComponent(searchTerm)}`);
}
