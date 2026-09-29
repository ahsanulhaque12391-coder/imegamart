/**
 * bKash Tokenized Checkout — Frontend Service
 *
 * Flow: orders.php creates the order first (unpaid, server total) → create.php
 * opens a bKash session for exactly that order → redirect to bkashURL →
 * callback.php executes server-side and marks the order paid only if bKash
 * confirms exactly its total → storefront result page.
 *
 * The browser never sends an amount or a callback URL: both are decided by the
 * server from the order.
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
 * Open a bKash payment session for an order the server has already created.
 * The server charges that order's own total.
 */
export async function createBkashPayment(orderId: string): Promise<BkashCreateResponse> {
  const res = await fetch(`${API_BASE}/create.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order_id: orderId }),
  });

  const data = await safeJsonParse(res) as BkashCreateResponse;
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'bKash পেমেন্ট তৈরি করতে ব্যর্থ। অ্যাডমিন প্যানেলে bKash credentials চেক করুন।');
  }
  return data;
}

/**
 * Remember the order across the bKash redirect (for the result page and the
 * browser's Purchase copy). It holds the SERVER order id and totals.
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
