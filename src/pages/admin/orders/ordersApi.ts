/**
 * Client for admin/orders-manage.php — the one order-management backend.
 * Every list, count, total and export is computed on the server from the same
 * filter, so what the page shows and what it exports always agree.
 */
import { authFetch } from '@/lib/apiFetch';

const BASE = '/api/admin/orders-manage.php';

export type Fulfilment =
  | 'received' | 'confirmed' | 'processing' | 'ready_to_ship'
  | 'dispatched' | 'delivered' | 'cancelled' | 'returned';

/** Another order placed with the same TxnID. */
export interface SameTxnOrder {
  orderId: string;
  fulfilment: Fulfilment;
}

export interface OrderRow {
  id: number;
  orderId: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  district: string;
  subtotal: number;
  delivery: number;
  discount: number;
  total: number;
  payment: string;
  paymentStatus: string;
  sameTxn?: SameTxnOrder[];
  settlement: string;
  fulfilment: Fulfilment;
  status: string;
  courier: string;
  tracking: string;
  rowVersion: number;
  createdAt: string;
  /** Timestamps rendered in Asia/Dhaka by the server. */
  dhaka?: Partial<Record<'placed' | 'confirmed' | 'paid' | 'dispatched' | 'delivered' | 'settled', string>>;
  /** Lines on the order, for the order cards. */
  items?: { name: string; variant: string; quantity: number }[];
  /** Fulfilment steps allowed from the current state. */
  nextFulfilment?: Fulfilment[];
}

export interface OrderSummary {
  orderCount: number;
  placedValue: number;
  paidValue: number;
  refundedValue: number;
  pendingCod: number;
  settledToMerchant: number;
  definition: string;
}

/**
 * Gross profit over the same filtered set.
 *
 * `ordersMissingCost` is not a footnote: those orders are left OUT of the
 * figures entirely, because an item with no recorded cost would otherwise be
 * counted as free and inflate the profit. The screen has to say so.
 */
export interface OrderProfit {
  available: boolean;
  goodsRevenue: number;
  goodsCost: number;
  grossProfit: number;
  ordersCosted: number;
  ordersMissingCost: number;
  definition: string;
}

export interface OrderPermissions {
  confirm: boolean;
  dispatch: boolean;
  refund: boolean;
  export: boolean;
  settle: boolean;
  bulk: boolean;
  edit?: boolean;
  delete?: boolean;
  testPurchase?: boolean;
  resendPurchase?: boolean;
}

export interface OrderList {
  rows: OrderRow[];
  statusCounts: Record<string, number>;
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
  dateBasis: string;
  range: { label: string; start: string; end: string };
  timezone: string;
  summary: OrderSummary;
  profit?: OrderProfit;
  permissions: OrderPermissions;
}

export interface OrderItem {
  productId: number | null;
  name: string;
  variant: string;
  quantity: number;
  price: number;
  total: number;
}

export interface OrderDetail {
  orderId: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  district: string;
  /** Thana/area the customer picked, and the zone that set the delivery charge. */
  deliveryArea: string;
  deliveryZone: string;
  address: string;
  notes: string;
  isTestOrder?: boolean;
  /** What each ad platform made of this order's Purchase; null = nothing sent yet. */
  purchase?: Record<PurchasePlatform, PurchaseStatus | null>;
  subtotal: number;
  delivery: number;
  discount: number;
  total: number;
  couponCode: string;
  payment: string;
  paymentPhone: string;
  paymentTxnId: string;
  sameTxn?: SameTxnOrder[];
  paymentStatus: string;
  /** 'manual' or 'paypulse' — decides which payment actions are allowed. */
  verificationMethod: 'manual' | 'paypulse';
  settlement: string;
  status: string;
  fulfilment: Fulfilment;
  nextFulfilment: Fulfilment[];
  courier: string;
  tracking: string;
  rowVersion: number;
  createdAt: string;
  items: OrderItem[];
  permissions: OrderPermissions;
}

export interface TimelineEntry {
  actor: string;
  dimension: string;
  from: string | null;
  to: string | null;
  reason: string;
  internalNote: string | null;
  customerVisible: boolean;
  at: string;
}

export interface BulkResult {
  selected: number;
  succeeded: number;
  failed: number;
  results: { orderId: string; ok: boolean; error: string }[];
}

/** A refused change; `status` 409 means someone else changed the order first. */
export class OrderActionError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function readJson(res: Response): Promise<{ success?: boolean; error?: string; data?: unknown }> {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

async function get<T>(params: URLSearchParams): Promise<T> {
  const res = await authFetch(`${BASE}?${params.toString()}`);
  const body = await readJson(res);
  if (!res.ok || !body.success) throw new OrderActionError(body.error || `HTTP ${res.status}`, res.status);
  return body.data as T;
}

async function post<T>(payload: Record<string, unknown>): Promise<T> {
  const res = await authFetch(BASE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await readJson(res);
  if (!res.ok || body.success === false) throw new OrderActionError(body.error || `HTTP ${res.status}`, res.status);
  return body.data as T;
}

export function listOrders(filters: URLSearchParams): Promise<OrderList> {
  const params = new URLSearchParams(filters);
  params.set('action', 'list');
  return get<OrderList>(params);
}

/** Dashboard totals over every order; revenue leaves out cancelled, returned and test orders. */
/** Test orders are in none of these. */
export interface DashboardStats {
  orderCount: number;
  /** Orders the shop has confirmed, and their value: the only sales. */
  confirmedCount: number;
  revenue: number;
  /** Placed, but nobody phoned the customer yet. */
  pendingCount: number;
  pendingValue: number;
  /** Cancelled or returned. */
  closedCount: number;
  /** The last 7 Asia/Dhaka days by order date, oldest first. */
  last7: { date: string; revenue: number; waiting: number }[];
}

export function getDashboardStats(): Promise<DashboardStats> {
  return get<DashboardStats>(new URLSearchParams({ action: 'dashboard' }));
}

export function getOrderDetail(orderId: string): Promise<OrderDetail> {
  return get<OrderDetail>(new URLSearchParams({ action: 'detail', orderId }));
}

export function getOrderTimeline(orderId: string): Promise<TimelineEntry[]> {
  return get<TimelineEntry[]>(new URLSearchParams({ action: 'timeline', orderId }));
}

export function updateOrderState(change: {
  orderId: string;
  dimension: 'fulfilment' | 'payment' | 'settlement' | 'note';
  to?: string;
  rowVersion?: number;
  reason?: string;
  internalNote?: string;
  customerVisible?: boolean;
}): Promise<unknown> {
  return post({ action: 'update', ...change });
}

export function bulkUpdateOrders(orderIds: string[], dimension: 'fulfilment', to: Fulfilment, reason: string): Promise<BulkResult> {
  return post<BulkResult>({ action: 'bulk', orderIds, dimension, to, reason });
}

/** Permanently removes every cancelled order (admin only); returns how many went. */
export function deleteCancelledOrders(): Promise<{ deleted: number }> {
  return post<{ deleted: number }>({ action: 'delete_cancelled' });
}

export type PurchasePlatform = 'meta' | 'tiktok' | 'ga4';
export type PurchaseStatus = 'sent' | 'retry' | 'failed' | 'stopped' | 'sending';

/** Admin only: send a real order's Purchase again to the platforms that have not accepted it. */
export function resendPurchase(orderId: string): Promise<{ platforms: Record<string, string> }> {
  return post({ action: 'resend_purchase', orderId });
}

export interface TestPurchaseResult {
  orderId: string;
  eventId: string;
  reason: string;
  platforms: Record<string, string>;
}

/** Admin-only override: send this test order's Purchase once to Meta/TikTok/GA4. */
export function sendTestPurchase(orderId: string): Promise<TestPurchaseResult> {
  return post<TestPurchaseResult>({ action: 'send_test_purchase', orderId });
}

// ── Labels ────────────────────────────────────────────────────────────────

export const PURCHASE_PLATFORM_LABELS: Record<PurchasePlatform, string> = { meta: 'Meta', tiktok: 'TikTok', ga4: 'Google Analytics' };
export const PURCHASE_STATUS_LABELS: Record<PurchaseStatus, string> = {
  sent: 'Sent',
  retry: 'Failed, tries again by itself',
  failed: 'Failed',
  stopped: 'Not sent',
  sending: 'Sending…',
};

export const FULFILMENT_LABELS: Record<Fulfilment, string> = {
  received: 'New',
  confirmed: 'Confirmed',
  processing: 'Processing',
  ready_to_ship: 'Ready to ship',
  dispatched: 'With courier',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  returned: 'Returned',
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  pending: 'Unpaid',
  paid: 'Paid',
  failed: 'Failed',
  partially_refunded: 'Partly refunded',
  refunded: 'Refunded',
};

export const SETTLEMENT_LABELS: Record<string, string> = {
  not_collected: 'Not collected',
  collected_by_courier: 'With courier',
  settled_to_merchant: 'Received by shop',
};

/** Status tabs, by the status stored on the order. */
export const STATUS_TABS: { value: string; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'pending', label: 'New' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'processing', label: 'Processing' },
  { value: 'ready', label: 'Ready to ship' },
  { value: 'shipped', label: 'With courier' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'returned', label: 'Returned' },
];

export const RANGE_PRESETS: { value: string; label: string }[] = [
  { value: 'all', label: 'All time' },
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last7', label: 'Last 7 days' },
  { value: 'last30', label: 'Last 30 days' },
  { value: 'this_month', label: 'This month' },
  { value: 'prev_month', label: 'Last month' },
  { value: 'custom', label: 'Custom dates' },
];

export const DATE_BASES: { value: string; label: string }[] = [
  { value: 'placed', label: 'Order date' },
  { value: 'confirmed', label: 'Confirmed date' },
  { value: 'paid', label: 'Payment date' },
  { value: 'dispatched', label: 'Dispatch date' },
  { value: 'delivered', label: 'Delivery date' },
  { value: 'closed', label: 'Closed date' },
  { value: 'settled', label: 'Settlement date' },
];

export const SORTS: { value: string; label: string }[] = [
  { value: 'created_at:desc', label: 'Newest first' },
  { value: 'created_at:asc', label: 'Oldest first' },
  { value: 'total:desc', label: 'Total: high → low' },
  { value: 'total:asc', label: 'Total: low → high' },
  { value: 'customer_name:asc', label: 'Customer name' },
  { value: 'delivered_at:desc', label: 'Recently delivered' },
];
