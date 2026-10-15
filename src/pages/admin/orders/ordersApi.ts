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
  settlement: string;
  fulfilment: Fulfilment;
  status: string;
  courier: string;
  tracking: string;
  rowVersion: number;
  createdAt: string;
  /** The fulfilment steps allowed from here, so a card can offer the next one. */
  nextFulfilment: Fulfilment[];
  /** What the order contains — name, variant and quantity only. */
  items: { name: string; variant: string; quantity: number }[];
  /** Timestamps rendered in Asia/Dhaka by the server. */
  dhaka?: Partial<Record<'placed' | 'confirmed' | 'paid' | 'dispatched' | 'delivered' | 'settled', string>>;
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
  subtotal: number;
  delivery: number;
  discount: number;
  total: number;
  couponCode: string;
  payment: string;
  paymentPhone: string;
  paymentTxnId: string;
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

// ── Labels ────────────────────────────────────────────────────────────────

export const FULFILMENT_LABELS: Record<Fulfilment, string> = {
  received: 'অর্ডার পাওয়া',
  confirmed: 'নিশ্চিত',
  processing: 'প্রসেসিং',
  ready_to_ship: 'পাঠানোর জন্য প্রস্তুত',
  dispatched: 'কুরিয়ারে পাঠানো',
  delivered: 'ডেলিভারি হয়েছে',
  cancelled: 'বাতিল',
  returned: 'ফেরত',
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  pending: 'পেমেন্ট বাকি',
  paid: 'পরিশোধিত',
  failed: 'ব্যর্থ',
  partially_refunded: 'আংশিক ফেরত',
  refunded: 'ফেরত দেওয়া',
};

export const SETTLEMENT_LABELS: Record<string, string> = {
  not_collected: 'সংগ্রহ হয়নি',
  collected_by_courier: 'কুরিয়ার সংগ্রহ করেছে',
  settled_to_merchant: 'দোকানে জমা হয়েছে',
};

/** Status tabs, by the status stored on the order. */
export const STATUS_TABS: { value: string; label: string }[] = [
  { value: 'all', label: 'সব' },
  { value: 'pending', label: 'অর্ডার পাওয়া' },
  { value: 'confirmed', label: 'নিশ্চিত' },
  { value: 'processing', label: 'প্রসেসিং' },
  { value: 'ready', label: 'পাঠানোর জন্য প্রস্তুত' },
  { value: 'shipped', label: 'কুরিয়ারে পাঠানো' },
  { value: 'delivered', label: 'ডেলিভারি হয়েছে' },
  { value: 'cancelled', label: 'বাতিল' },
  { value: 'returned', label: 'ফেরত' },
];

export const RANGE_PRESETS: { value: string; label: string }[] = [
  { value: 'all', label: 'সব সময়' },
  { value: 'today', label: 'আজ' },
  { value: 'yesterday', label: 'গতকাল' },
  { value: 'last7', label: 'শেষ ৭ দিন' },
  { value: 'last30', label: 'শেষ ৩০ দিন' },
  { value: 'this_month', label: 'এই মাস' },
  { value: 'prev_month', label: 'গত মাস' },
  { value: 'custom', label: 'নির্দিষ্ট তারিখ' },
];

export const DATE_BASES: { value: string; label: string }[] = [
  { value: 'placed', label: 'অর্ডারের তারিখ' },
  { value: 'confirmed', label: 'নিশ্চিতের তারিখ' },
  { value: 'paid', label: 'পেমেন্টের তারিখ' },
  { value: 'dispatched', label: 'পাঠানোর তারিখ' },
  { value: 'delivered', label: 'ডেলিভারির তারিখ' },
  { value: 'closed', label: 'বন্ধের তারিখ' },
  { value: 'settled', label: 'সেটেলমেন্টের তারিখ' },
];

export const SORTS: { value: string; label: string }[] = [
  { value: 'created_at:desc', label: 'নতুন আগে' },
  { value: 'created_at:asc', label: 'পুরাতন আগে' },
  { value: 'total:desc', label: 'মোট: বেশি → কম' },
  { value: 'total:asc', label: 'মোট: কম → বেশি' },
  { value: 'customer_name:asc', label: 'গ্রাহকের নাম' },
  { value: 'delivered_at:desc', label: 'সাম্প্রতিক ডেলিভারি' },
];
