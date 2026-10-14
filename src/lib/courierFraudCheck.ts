import { authFetch } from '@/lib/apiFetch';

const API_BASE = '/api';

export interface CourierFraudResult {
  source: 'steadfast' | 'pathao' | 'redx';
  available: boolean;
  error?: string;
  totalDelivered: number;
  totalReturned: number;
  totalPartial: number;
  totalCancelled: number;
  totalParcels: number;
  deliveryRate: number;
  returnRate: number;
  flagged: boolean;
  /** Pathao only: its merchant-panel label (e.g. "fraud_customer"); Pathao gives no counts. */
  rating?: string;
}

/**
 * Check fraud via backend API (avoids CORS issues)
 */
export async function checkAllCourierFraud(phone: string): Promise<CourierFraudResult[]> {
  if (!phone?.trim()) return [];

  try {
    const res = await authFetch(`${API_BASE}/courier/courier.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'fraud_check', phone: phone.trim() }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      console.error('Fraud check API error:', err);
      return [];
    }

    const json = await res.json();
    return json.data || [];
  } catch (err) {
    console.error('Fraud check failed:', err);
    return [];
  }
}
