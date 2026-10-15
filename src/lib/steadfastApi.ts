import { getCourierConfig } from './courierConfig';

/**
 * Steadfast Courier API Integration
 * Docs: https://portal.packzy.com/api/v1
 * 
 * Authentication: Api-Key + Secret-Key in headers
 * Base URL (Production): https://portal.packzy.com/api/v1
 * 
 * CORS Note: Direct browser calls may be blocked by CORS.
 * For production, route through a backend/edge function.
 */

async function steadfastFetch(endpoint: string, options: RequestInit = {}) {
  const config = getCourierConfig().steadfast;
  if (!config.apiKey?.trim()) {
    throw new Error('Steadfast API key is not set');
  }
  if (!config.secretKey?.trim()) {
    throw new Error('Steadfast secret key is not set');
  }

  const baseUrl = config.baseUrl?.trim() || 'https://portal.packzy.com/api/v1';

  const res = await fetch(`${baseUrl}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Api-Key': config.apiKey.trim(),
      'Secret-Key': config.secretKey.trim(),
      ...options.headers,
    },
  });

  if (!res.ok) {
    let errMsg: string;
    try {
      const errData = await res.json();
      errMsg = errData.message || errData.errors
        ? JSON.stringify(errData.errors || errData.message)
        : `HTTP ${res.status}`;
    } catch {
      errMsg = await res.text().catch(() => `HTTP ${res.status}`);
    }
    throw new Error(`Steadfast API Error (${res.status}): ${errMsg}`);
  }

  const data = await res.json();

  // Steadfast wraps responses in { status, message, data }
  if (data.status && data.status !== 200 && data.status !== 'success') {
    throw new Error(`Steadfast: ${data.message || 'Unknown error'}`);
  }

  return data;
}

// ─── API Methods ───

/**
 * Create a single delivery order
 * POST /create_order
 */
export async function steadfastCreateOrder(params: {
  invoice: string;
  recipient_name: string;
  recipient_phone: string;
  recipient_address: string;
  cod_amount: number;
  note?: string;
}) {
  // Validate required fields
  if (!params.invoice?.trim()) throw new Error('Invoice number is required');
  if (!params.recipient_name?.trim()) throw new Error('Recipient name is required');
  if (!params.recipient_phone?.trim()) throw new Error('Recipient phone is required');
  if (!params.recipient_address?.trim()) throw new Error('Recipient address is required');
  if (params.cod_amount < 0) throw new Error('COD amount must be 0 or more');

  // Validate BD phone number (11 digits, starts with 01)
  const phone = params.recipient_phone.replace(/\s+/g, '');
  if (!/^01[3-9]\d{8}$/.test(phone)) {
    throw new Error('Enter a valid Bangladeshi phone number (01XXXXXXXXX)');
  }

  return steadfastFetch('/create_order', {
    method: 'POST',
    body: JSON.stringify({
      ...params,
      recipient_phone: phone,
    }),
  });
}

/**
 * Create multiple orders at once
 * POST /create_order/bulk-order
 * Max 500 orders per request
 */
export async function steadfastBulkCreate(orders: Array<{
  invoice: string;
  recipient_name: string;
  recipient_phone: string;
  recipient_address: string;
  cod_amount: number;
  note?: string;
}>) {
  if (!orders.length) throw new Error('No orders given');
  if (orders.length > 500) throw new Error('At most 500 orders at a time');

  return steadfastFetch('/create_order/bulk-order', {
    method: 'POST',
    body: JSON.stringify({ data: orders }),
  });
}

/**
 * Track order by Consignment ID
 * GET /status_by_cid/{consignment_id}
 */
export async function steadfastTrackByConsignment(consignmentId: string) {
  if (!consignmentId?.trim()) throw new Error('Consignment ID is required');
  return steadfastFetch(`/status_by_cid/${consignmentId.trim()}`);
}

/**
 * Track order by Invoice number
 * GET /status_by_invoice/{invoice}
 */
export async function steadfastTrackByInvoice(invoice: string) {
  if (!invoice?.trim()) throw new Error('Invoice number is required');
  return steadfastFetch(`/status_by_invoice/${invoice.trim()}`);
}

/**
 * Track order by Tracking Code
 * GET /status_by_trackingcode/{tracking_code}
 */
export async function steadfastTrackByTrackingCode(trackingCode: string) {
  if (!trackingCode?.trim()) throw new Error('Tracking code is required');
  return steadfastFetch(`/status_by_trackingcode/${trackingCode.trim()}`);
}

/**
 * Get current balance
 * GET /get_balance
 */
export async function steadfastGetBalance() {
  return steadfastFetch('/get_balance');
}

/**
 * Cancel an order (only if not yet picked up)
 * POST /cancel_order
 * Body: { consignment_id: string }
 */
export async function steadfastCancelOrder(consignmentId: string) {
  if (!consignmentId?.trim()) throw new Error('Consignment ID is required');
  return steadfastFetch('/cancel_order', {
    method: 'POST',
    body: JSON.stringify({ consignment_id: consignmentId.trim() }),
  });
}

/**
 * Check if a phone number is flagged for fraud
 * POST /fraud_check
 * Body: { phone: string }
 */
export async function steadfastFraudCheck(phone: string) {
  if (!phone?.trim()) throw new Error('Phone number is required');
  return steadfastFetch('/fraud_check', {
    method: 'POST',
    body: JSON.stringify({ phone: phone.trim() }),
  });
}
