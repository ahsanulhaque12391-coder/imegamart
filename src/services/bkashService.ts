/**
 * bKash Tokenized Checkout — Frontend Service
 * Uses new /api/bkash/ endpoint structure
 * Flow: create → redirect to bkashURL → callback (server-side execute) → frontend result page
 */

import type { OrderData } from '@/services/api';

const API_BASE = '/api/bkash';

interface BkashCreateResponse {
  success: boolean;
  data: {
    bkashURL: string;
    paymentID: string;
    paymentCreateTime: string;
    transactionStatus: string;
    amount: string;
    intent: string;
    currency: string;
    merchantInvoiceNumber: string;
  };
  error?: string;
}

interface BkashExecuteResponse {
  success: boolean;
  data: {
    paymentID: string;
    trxID: string;
    transactionStatus: string;
    amount: string;
    currency: string;
    intent: string;
    paymentExecuteTime: string;
    merchantInvoiceNumber: string;
    payerReference: string;
    statusCode: string;
    statusMessage: string;
  };
  error?: string;
}

/**
 * Safe JSON parser — handles empty/non-JSON responses
 */
async function safeJsonParse(res: Response): Promise<unknown> {
  const contentType = res.headers.get('content-type') || '';
  const rawText = await res.text();

  if (!rawText || rawText.trim() === '') {
    throw new Error('সার্ভার থেকে কোনো রেসপন্স আসেনি। bKash কনফিগারেশন চেক করুন।');
  }

  if (rawText.trim().startsWith('<?php') || rawText.trim().startsWith('<?')) {
    throw new Error('সার্ভার PHP এক্সিকিউট করতে পারছে না। হোস্টিং কনফিগারেশন চেক করুন।');
  }

  if (!contentType.includes('application/json')) {
    console.error('Non-JSON bKash API response:', rawText.substring(0, 500));
    throw new Error('সার্ভার থেকে অপ্রত্যাশিত রেসপন্স এসেছে। API কনফিগারেশন চেক করুন।');
  }

  try {
    return JSON.parse(rawText);
  } catch {
    console.error('Invalid JSON from bKash API:', rawText.substring(0, 500));
    throw new Error('সার্ভার থেকে ভুল ডাটা এসেছে। অ্যাডমিন প্যানেলে bKash সেটিংস চেক করুন।');
  }
}

/**
 * Step 1: Create bKash payment and get redirect URL
 * Callback URL points to the SERVER-SIDE callback.php which executes payment
 * then redirects to frontend /bkash/callback with result params
 */
export async function createBkashPayment(
  amount: number,
  orderId: string,
): Promise<BkashCreateResponse> {
  // Callback goes to SERVER-SIDE handler, not frontend
  const callbackURL = `${window.location.origin}/api/bkash/callback.php`;

  const res = await fetch(`${API_BASE}/create.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount,
      order_id: orderId,
      callback_url: callbackURL,
    }),
  });

  const data = await safeJsonParse(res) as BkashCreateResponse;
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'bKash পেমেন্ট তৈরি করতে ব্যর্থ। অ্যাডমিন প্যানেলে bKash credentials চেক করুন।');
  }
  return data;
}

/**
 * Step 2: Execute bKash payment (called from frontend if needed)
 * Note: In the new flow, callback.php handles execution server-side
 * This is kept as fallback for manual verification
 */
export async function executeBkashPayment(paymentID: string): Promise<BkashExecuteResponse> {
  const res = await fetch(`${API_BASE}/execute.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentID }),
  });

  const data = await safeJsonParse(res) as BkashExecuteResponse;
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'bKash পেমেন্ট সম্পন্ন করতে ব্যর্থ');
  }
  return data;
}

/**
 * Store pending order data before bKash redirect
 */
export function storePendingOrder(orderData: OrderData): void {
  sessionStorage.setItem('bkash_pending_order', JSON.stringify(orderData));
}

export function getPendingOrder(): OrderData | null {
  const data = sessionStorage.getItem('bkash_pending_order');
  if (!data) return null;
  try {
    return JSON.parse(data) as OrderData;
  } catch {
    return null;
  }
}

export function clearPendingOrder(): void {
  sessionStorage.removeItem('bkash_pending_order');
}
