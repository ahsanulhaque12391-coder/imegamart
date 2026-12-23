/**
 * Central API Service Layer
 * Connects React frontend to PHP/MySQL backend
 * All data flows through backend API — no localStorage fallbacks.
 *
 * Storefront reads never substitute invented data: when the API is unavailable
 * the call throws (or returns "not configured") and the UI shows an honest
 * unavailable/empty state instead of demo products, ratings or countdowns.
 */

import type { Product, ProductFaq, Category, Coupon, Review, HeroSlide, HeroSideBanner, DeliveryCharges, ContactInfo, PromoBanner } from '@/types';
import { parseConfiguredPromoBanners } from '@/lib/promoBanners';
import { authFetch, isNetworkError, NetworkError, REQUEST_TIMEOUT_MS } from '@/lib/apiFetch';

const API_BASE = '/api';

// ─── Shared types for loosely-typed backend JSON ───

/** Generic object shape returned by the PHP backend. */
type RawRecord = Record<string, unknown>;

/** Result of a backend mutation (create/update/delete/save/auth action). */
export interface ApiMutationResult {
  success?: boolean;
  id?: number | string;
  error?: string;
  message?: string;
  [key: string]: unknown;
}

/** Coerce an unknown value to a plain record (empty object if not one). */
function asRecord(value: unknown): RawRecord {
  return value !== null && typeof value === 'object' ? (value as RawRecord) : {};
}

/** Extract a list payload that may arrive as an array or `{ data: [...] }`. */
function extractList(res: unknown): unknown[] {
  if (Array.isArray(res)) return res;
  const data = asRecord(res).data;
  return Array.isArray(data) ? data : [];
}

function isRawPhpSourceResponse(rawBody: string): boolean {
  const trimmed = rawBody.trim();
  return trimmed.startsWith('<?php') || trimmed.includes("require_once __DIR__") || trimmed.includes('function getInput()');
}

function getPhpExecutionError(): Error {
  return new Error('The PHP API is not running in this environment, so products cannot be saved. Test on live PHP hosting or publish the latest frontend.');
}

// ─── Debug Log System ───
export interface ApiDebugEntry {
  id: string;
  timestamp: string;
  method: string;
  url: string;
  requestBody?: unknown;
  status: number | null;
  responseBody?: unknown;
  error?: string;
  duration: number;
}

const MAX_DEBUG_ENTRIES = 20;
let debugLog: ApiDebugEntry[] = [];
let debugListeners: Array<() => void> = [];

export function getApiDebugLog(): ApiDebugEntry[] {
  return debugLog;
}

export function clearApiDebugLog(): void {
  debugLog = [];
  debugListeners.forEach(fn => fn());
}

export function onDebugLogChange(fn: () => void): () => void {
  debugListeners.push(fn);
  return () => { debugListeners = debugListeners.filter(l => l !== fn); };
}

function addDebugEntry(entry: ApiDebugEntry) {
  debugLog = [entry, ...debugLog].slice(0, MAX_DEBUG_ENTRIES);
  debugListeners.forEach(fn => fn());
}

/** An error response from the PHP API, with its `code`/`field` hints intact. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly field: string;
  readonly mfaRequired: boolean;

  constructor(message: string, status: number, code = '', field = '', mfaRequired = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.field = field;
    this.mfaRequired = mfaRequired;
  }
}

/** Order creation may wait on SMS/mail providers before the server answers; the idempotency key makes a late retry safe. */
const ORDER_TIMEOUT_MS = 25_000;

async function apiCall<T>(endpoint: string, options?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const url = `${API_BASE}/${endpoint}`;
  const { timeoutMs, ...init } = options ?? {};
  const startTime = Date.now();
  const entryId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  let requestBodyParsed: unknown = undefined;
  if (options?.body && typeof options.body === 'string') {
    try { requestBodyParsed = JSON.parse(options.body); } catch { requestBodyParsed = options.body; }
  }

  let status: number | null = null;
  let rawBody = '';

  try {
    const res = await authFetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...init.headers,
      },
    }, timeoutMs ?? REQUEST_TIMEOUT_MS);

    status = res.status;
    const contentType = res.headers.get('content-type') || '';
    rawBody = await res.text();
    const isJson = contentType.includes('application/json');

    if (isRawPhpSourceResponse(rawBody)) {
      const err = getPhpExecutionError();
      addDebugEntry({ id: entryId, timestamp: new Date().toISOString(), method: options?.method || 'GET', url, requestBody: requestBodyParsed, status, responseBody: rawBody.slice(0, 300), error: err.message, duration: Date.now() - startTime });
      throw err;
    }

    let body: unknown = null;
    if (rawBody && isJson) {
      try { body = JSON.parse(rawBody); } catch {
        addDebugEntry({ id: entryId, timestamp: new Date().toISOString(), method: options?.method || 'GET', url, requestBody: requestBodyParsed, status, responseBody: rawBody.slice(0, 500), error: 'Invalid JSON', duration: Date.now() - startTime });
        throw new Error('Server returned invalid JSON');
      }
    }

    if (!res.ok) {
      const record = asRecord(body);
      const bodyErr = record.error;
      const errMsg = (typeof bodyErr === 'string' && bodyErr) || (rawBody ? `API error ${res.status}` : 'Server returned empty response');
      addDebugEntry({ id: entryId, timestamp: new Date().toISOString(), method: options?.method || 'GET', url, requestBody: requestBodyParsed, status, responseBody: body || rawBody.slice(0, 500), error: errMsg, duration: Date.now() - startTime });
      // Carry the server's machine-readable hints so a rejection can be shown
      // against the right field instead of only in the generic error box.
      throw new ApiError(errMsg, res.status, typeof record.code === 'string' ? record.code : '', typeof record.field === 'string' ? record.field : '', record.mfaRequired === true);
    }

    if (!isJson) {
      const errMsg = rawBody ? 'Server returned non-JSON response' : 'Server returned empty response';
      addDebugEntry({ id: entryId, timestamp: new Date().toISOString(), method: options?.method || 'GET', url, requestBody: requestBodyParsed, status, responseBody: rawBody.slice(0, 500), error: errMsg, duration: Date.now() - startTime });
      throw new Error(errMsg);
    }

    // Success
    addDebugEntry({ id: entryId, timestamp: new Date().toISOString(), method: options?.method || 'GET', url, requestBody: requestBodyParsed, status, responseBody: body, duration: Date.now() - startTime });
    return body as T;
  } catch (err) {
    if (!status) {
      // Network error — fetch itself failed, or the request timed out
      const message = err instanceof Error ? err.message : 'Network error';
      addDebugEntry({ id: entryId, timestamp: new Date().toISOString(), method: options?.method || 'GET', url, requestBody: requestBodyParsed, status: null, error: message, duration: Date.now() - startTime });
      if (isNetworkError(err)) throw err instanceof NetworkError ? err : new NetworkError(message, err);
    }
    throw err;
  }
}

// ─── Mappers ───

const PRODUCT_PLACEHOLDER_IMAGE = '/placeholder.svg';

/**
 * Normalize image URL — ensure absolute path for cross-browser compatibility
 * Relative paths like "uploads/img.jpg" become "/uploads/img.jpg"
 * Already absolute URLs (http/https/data:) are left untouched
 */
function normalizeImageUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return PRODUCT_PLACEHOLDER_IMAGE;
  // Already absolute or data URI
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('data:') || trimmed.startsWith('/')) {
    return trimmed;
  }
  // Relative path like "uploads/image.jpg" → "/uploads/image.jpg"
  return '/' + trimmed;
}

function normalizeStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map(item => item.trim());
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];

    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map(item => item.trim());
      }
    } catch {
      return trimmed.split(',').map(item => item.trim()).filter(Boolean);
    }
  }

  return [];
}

/** Raw product row as returned by products.php (snake_case + legacy camelCase). */
interface RawProduct {
  id?: string | number;
  name?: string; slug?: string; description?: string;
  short_description?: string; shortDescription?: string;
  seo_title?: string | null; seo_description?: string | null;
  price?: string | number;
  original_price?: string | number; originalPrice?: string | number;
  cost_price?: string | number | null; costPrice?: string | number | null;
  images?: unknown; media?: unknown;
  category?: string; category_slug?: string; categorySlug?: string;
  stock?: string | number; sku?: string; weight?: string; brand?: string;
  is_featured?: string | number; isFeatured?: string | number;
  is_trending?: string | number; isTrending?: string | number;
  is_best_seller?: string | number; isBestSeller?: string | number;
  is_new_arrival?: string | number; isNewArrival?: string | number;
  is_flash_sale?: string | number; isFlashSale?: string | number;
  flash_sale_end_date?: string; flashSaleEndDate?: string;
  rating?: string | number; review_count?: string | number; reviewCount?: string | number;
  tags?: unknown; variants?: unknown; attributes?: unknown; specifications?: unknown;
  faqs?: unknown; box_contents?: unknown; boxContents?: unknown;
  allow_preorder?: string | number | boolean; allowPreorder?: string | number | boolean;
  sold_count?: string | number; sold_base?: string | number; soldBase?: string | number;
  show_stock_badge?: string | number | boolean; showStockBadge?: string | number | boolean;
  inline_checkout?: string | number | boolean; inlineCheckout?: string | number | boolean;
  created_at?: string; createdAt?: string; updated_at?: string; updatedAt?: string;
}

/** Raw category row as returned by categories.php. */
interface RawCategory {
  id?: string | number;
  name: string; slug: string; icon?: string;
  image_url?: string; image?: string;
  product_count?: string | number; productCount?: string | number;
  is_active?: string | number; isActive?: string | number;
  sort_order?: string | number; sortOrder?: string | number;
  parent_id?: string | number | null; google_category?: string | null;
}

/** Keeps only complete {question, answer} rows — a half-filled row is not a FAQ. */
function normalizeFaqs(raw: unknown): ProductFaq[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === 'object')
    .map((r) => ({ question: String(r.question ?? '').trim(), answer: String(r.answer ?? '').trim() }))
    .filter((f) => f.question !== '' && f.answer !== '');
}

export function mapApiProduct(p: RawProduct): Product {
  const images = normalizeStringArray(p.images).map(normalizeImageUrl);
  // "No cost recorded" (null) must stay undefined: the profit report tells it
  // apart from a cost of zero, and the admin form must not turn it into "".
  const rawCost = p.cost_price ?? p.costPrice;

  return {
    id: String(p.id || ''), name: p.name || '', slug: p.slug || '', description: p.description || '',
    shortDescription: p.short_description || p.shortDescription || undefined,
    seoTitle: p.seo_title || undefined, seoDescription: p.seo_description || undefined,
    price: Number(p.price) || 0, originalPrice: p.original_price != null ? Number(p.original_price) : (p.originalPrice != null ? Number(p.originalPrice) : undefined),
    costPrice: rawCost === null || rawCost === undefined || rawCost === '' ? undefined : Number(rawCost),
    images: images.length > 0 ? images : [PRODUCT_PLACEHOLDER_IMAGE], media: Array.isArray(p.media) ? p.media : [],
    category: p.category || '', categorySlug: p.category_slug || p.categorySlug || '',
    stock: Number(p.stock || 0), sku: p.sku || undefined,
    weight: p.weight || undefined, brand: p.brand || undefined,
    isFeatured: Number(p.is_featured ?? p.isFeatured ?? 0) === 1, isTrending: Number(p.is_trending ?? p.isTrending ?? 0) === 1,
    isBestSeller: Number(p.is_best_seller ?? p.isBestSeller ?? 0) === 1, isNewArrival: Number(p.is_new_arrival ?? p.isNewArrival ?? 0) === 1,
    isFlashSale: Number(p.is_flash_sale ?? p.isFlashSale ?? 0) === 1,
    flashSaleEndDate: p.flash_sale_end_date || p.flashSaleEndDate || undefined,
    rating: Number(p.rating || 0), reviewCount: Number(p.review_count || p.reviewCount || 0),
    tags: normalizeStringArray(p.tags), variants: Array.isArray(p.variants) ? p.variants : undefined,
    attributes: Array.isArray(p.attributes) ? p.attributes : undefined,
    specifications: Array.isArray(p.specifications) ? p.specifications : undefined,
    faqs: normalizeFaqs(p.faqs),
    boxContents: normalizeStringArray(p.boxContents ?? p.box_contents),
    allowPreorder: Number(p.allow_preorder ?? p.allowPreorder ?? 0) === 1,
    soldCount: Number(p.sold_count ?? 0), soldBase: Number(p.sold_base ?? p.soldBase ?? 0),
    showStockBadge: Number(p.show_stock_badge ?? p.showStockBadge ?? 0) === 1,
    inlineCheckout: Number(p.inline_checkout ?? p.inlineCheckout ?? 0) === 1,
    createdAt: p.created_at || p.createdAt || '', updatedAt: p.updated_at || p.updatedAt || '',
  };
}

function mapApiCategory(c: RawCategory): Category {
  const rawImage = c.image_url || c.image;
  return {
    id: String(c.id), name: c.name, slug: c.slug, icon: c.icon || 'ShoppingBasket',
    image: rawImage ? normalizeImageUrl(rawImage) : undefined,
    productCount: Number(c.product_count || c.productCount || 0),
    isActive: Number(c.is_active ?? c.isActive ?? 1) === 1,
    sortOrder: Number(c.sort_order || c.sortOrder || 0),
    parentId: c.parent_id ? String(c.parent_id) : undefined,
    // Without this the admin form opened empty and saving wiped the stored value.
    googleCategory: c.google_category || undefined,
  };
}

// ─── Products ───

// The first plain list request of a page load reuses the one index.html's boot
// script already started while the bundle was still downloading (same pattern
// as getSettings and __imBootSettings above). Admin screens pass `fresh`: the
// boot request may predate sign-in, and its public shape (capped stock, no sold
// base) must never fill a form that is saved back.
let _productsBootUsed = false;

export async function getProducts(opts?: { category?: string; search?: string; slug?: string; fresh?: boolean }, signal?: AbortSignal): Promise<Product[]> {
  const params = new URLSearchParams();
  if (opts?.category) params.set('category', opts.category);
  if (opts?.search) params.set('search', opts.search);
  if (opts?.slug) params.set('slug', opts.slug);
  if (!opts?.fresh && !opts?.category && !opts?.search && !opts?.slug && !_productsBootUsed && typeof window !== 'undefined') {
    _productsBootUsed = true;
    const boot = (window as unknown as { __imBootProducts?: Promise<unknown | null> }).__imBootProducts;
    if (boot) {
      const data = await boot.catch(() => null);
      if (data && typeof data === 'object' && Array.isArray((data as { data?: unknown }).data)) {
        return extractList(data).map((item) => mapApiProduct(item as RawProduct));
      }
    }
  }
  const res = await apiCall<unknown>(`products.php?${params}`, { signal });
  return extractList(res).map((item) => mapApiProduct(item as RawProduct));
}

export async function getProductBySlug(slug: string, signal?: AbortSignal): Promise<Product | null> {
  const products = await getProducts({ slug }, signal);
  return products[0] || null;
}

export async function createProduct(data: Record<string, unknown>): Promise<ApiMutationResult> {
  return apiCall('products.php', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateProduct(id: number | string, data: Record<string, unknown>): Promise<ApiMutationResult> {
  return apiCall('products.php', { method: 'POST', body: JSON.stringify({ id, ...data, _method: 'PUT' }) });
}

export async function deleteProduct(id: number | string): Promise<ApiMutationResult> {
  return apiCall(`products.php?id=${id}`, { method: 'POST', body: JSON.stringify({ _method: 'DELETE' }) });
}

// ─── Categories ───

// First call reuses index.html's boot request, like products and settings.
let _categoriesBootUsed = false;

export async function getCategories(): Promise<Category[]> {
  if (!_categoriesBootUsed && typeof window !== 'undefined') {
    _categoriesBootUsed = true;
    const boot = (window as unknown as { __imBootCategories?: Promise<unknown | null> }).__imBootCategories;
    if (boot) {
      const data = await boot.catch(() => null);
      if (data && typeof data === 'object') {
        return extractList(data).map((item) => mapApiCategory(item as RawCategory));
      }
    }
  }
  const res = await apiCall<unknown>('categories.php');
  return extractList(res).map((item) => mapApiCategory(item as RawCategory));
}

export async function createCategory(data: Record<string, unknown>): Promise<ApiMutationResult> {
  return apiCall('categories.php', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateCategory(id: number | string, data: Record<string, unknown>): Promise<ApiMutationResult> {
  return apiCall('categories.php', { method: 'POST', body: JSON.stringify({ id, ...data, _method: 'PUT' }) });
}

export async function deleteCategory(id: number | string): Promise<ApiMutationResult> {
  return apiCall(`categories.php?id=${id}`, { method: 'POST', body: JSON.stringify({ _method: 'DELETE' }) });
}

// ─── Orders ───

export interface OrderData {
  orderId: string;
  customerName: string;
  customerPhone: string;
  district: string;
  address: string;
  items: Array<{ productId?: string; productName: string; quantity: number; price: number; variant?: string }>;
  subtotal: number;
  delivery: number;
  discount?: number;
  total: number;
  payment: string;
  paymentPhone?: string;
  paymentTxnId?: string;
  /** The customer's own delivery note; stored in orders.notes. */
  note?: string;
  /** 'gateway': bKash is paid on bKash's own page after the order exists. */
  paymentMode?: 'gateway';
  /** Optional: this browser session's opt-in checkout-assistance draft. */
  checkoutAttemptRef?: string;
  /** Same key on every retry of the same order: orders.php replays instead of creating a duplicate. */
  idempotencyKey?: string;
  /** Browser-only: a Buy Now order, so a bKash result must not clear the cart. */
  buyNow?: boolean;
  couponCode?: string;
  status: string;
  createdAt: string;
}

export interface ApiOrder {
  id?: number;
  order_id: string;
  customer_name: string;
  customer_phone: string;
  customer_email?: string;
  district: string;
  address: string;
  subtotal: number;
  delivery: number;
  discount?: number;
  total: number;
  payment: string;
  payment_phone?: string;
  payment_txn_id?: string;
  status: string;
  tracking_number?: string;
  courier_name?: string;
  created_at: string;
  updated_at?: string;
  items?: Array<{ product_id?: number; product_name: string; quantity: number; price: number; variant?: string; total?: number }>;
}

/** Raw order as accepted from callers (camelCase) or the backend (snake_case). */
interface RawOrder {
  id?: number;
  order_id: string; orderId?: string;
  customer_name: string; customerName?: string;
  customer_phone: string; customerPhone?: string;
  district: string;
  address: string;
  subtotal?: string | number;
  delivery?: string | number;
  discount?: string | number;
  total?: string | number;
  payment: string;
  payment_phone?: string; paymentPhone?: string;
  payment_txn_id?: string; paymentTxnId?: string;
  status?: string;
  tracking_number?: string; trackingNumber?: string;
  courier_name?: string; courierName?: string;
  created_at?: string; createdAt?: string;
  items?: ApiOrder['items'];
}

function toApiOrder(o: RawOrder): ApiOrder {
  return {
    id: o.id,
    order_id: o.orderId || o.order_id,
    customer_name: o.customerName || o.customer_name,
    customer_phone: o.customerPhone || o.customer_phone,
    district: o.district,
    address: o.address,
    subtotal: Number(o.subtotal),
    delivery: Number(o.delivery),
    discount: Number(o.discount || 0),
    total: Number(o.total),
    payment: o.payment,
    payment_phone: o.paymentPhone || o.payment_phone,
    payment_txn_id: o.paymentTxnId || o.payment_txn_id,
    status: o.status || 'pending',
    tracking_number: o.trackingNumber || o.tracking_number,
    courier_name: o.courierName || o.courier_name,
    created_at: o.createdAt || o.created_at || new Date().toISOString(),
    items: o.items,
  };
}

export async function getOrders(status?: string, search?: string): Promise<ApiOrder[]> {
  const params = new URLSearchParams();
  if (status && status !== 'all') params.set('status', status);
  if (search) params.set('search', search);
  const res = await apiCall<unknown>(`orders.php?${params}`);
  return extractList(res).map((item) => toApiOrder(item as RawOrder));
}

export async function createOrder(data: OrderData): Promise<ApiMutationResult> {
  return apiCall('orders.php', { method: 'POST', body: JSON.stringify(data), timeoutMs: ORDER_TIMEOUT_MS });
}

export async function updateOrder(orderId: string, updates: Record<string, unknown>): Promise<ApiMutationResult> {
  return apiCall('orders.php', { method: 'PUT', body: JSON.stringify({ orderId, ...updates }) });
}

export async function deleteOrder(orderId: string): Promise<ApiMutationResult> {
  return apiCall(`orders.php?id=${orderId}`, { method: 'DELETE' });
}

// ─── Settings ───

let _settingsCache: { data: Record<string, unknown>; ts: number } | null = null;
let _settingsInFlight: Promise<Record<string, unknown>> | null = null;
let _settingsBootUsed = false;
const SETTINGS_CACHE_TTL = 30_000; // 30 seconds client-side cache

export async function getSettings(forceRefresh = false): Promise<Record<string, unknown>> {
  // Client-side dedup: return cached data if fresh
  if (!forceRefresh && _settingsCache && Date.now() - _settingsCache.ts < SETTINGS_CACHE_TTL) {
    return _settingsCache.data;
  }
  // Dedup in-flight requests: if a fetch is already in progress, reuse it
  if (!forceRefresh && _settingsInFlight) {
    return _settingsInFlight;
  }
  // The first request of a page load reuses the one index.html's boot script
  // already started while the bundle downloaded; refreshes bust caches.
  const boot = !_settingsBootUsed && !forceRefresh && typeof window !== 'undefined'
    ? (window as unknown as { __imBootSettings?: Promise<Record<string, unknown> | null> }).__imBootSettings
    : undefined;
  _settingsBootUsed = true;
  const fresh = () => apiCall<Record<string, unknown>>(`settings.php?_t=${Date.now()}`);
  _settingsInFlight = (boot ? boot.then((data) => (data && typeof data === 'object' ? data : fresh())) : fresh())
    .then(data => {
      _settingsCache = { data, ts: Date.now() };
      _settingsInFlight = null;
      return data;
    })
    .catch(err => {
      _settingsInFlight = null;
      throw err;
    });
  return _settingsInFlight;
}

export function invalidateSettingsCache() {
  _settingsCache = null;
}

export async function saveSetting(key: string, value: unknown): Promise<ApiMutationResult> {
  return apiCall('settings.php', { method: 'POST', body: JSON.stringify({ key, value }) });
}

/**
 * Read one settings key as an admin.
 *
 * getSettings() returns only the keys the storefront is allowed to see; admin
 * configuration (alert switches, SMS settings) is deliberately not in that
 * list, so it has to be asked for by key with the admin session attached.
 */
export async function getAdminSetting<T>(key: string): Promise<T | null> {
  const res = await apiCall<{ value?: T | null }>(`settings.php?key=${encodeURIComponent(key)}&admin=1&_t=${Date.now()}`);
  return (res?.value ?? null) as T | null;
}

// ─── Convenience Settings Getters ───
// Each getter returns only what an admin actually configured. A failed settings
// request propagates as an error so the caller can show an unavailable state.

function parseSetting(value: unknown): unknown {
  if (typeof value !== 'string') return value ?? null;
  try { return JSON.parse(value); } catch { return null; }
}

export async function getHeroSlides(): Promise<HeroSlide[]> {
  const settings = await getSettings();
  const slides = parseSetting(settings.hero_slides);
  return Array.isArray(slides) ? (slides as HeroSlide[]) : [];
}

export async function getHeroSideBanner(): Promise<HeroSideBanner | null> {
  const settings = await getSettings();
  const banner = parseSetting(settings.hero_side_banner) as HeroSideBanner | null;
  return banner && banner.isActive && typeof banner.image === 'string' && banner.image.trim() ? banner : null;
}

/** Storefront banners: admin-configured only (no built-in promotional defaults). */
export async function getPromoBanners(): Promise<PromoBanner[]> {
  const settings = await getSettings();
  return parseConfiguredPromoBanners(settings.promo_banners);
}

/**
 * Delivery charges exactly as orders.php will apply them: the saved
 * `delivery_charges` setting, or — when none is saved — the server's own
 * fallback of ৳80 in Dhaka city / ৳100 in its sub-area / ৳130 outside with no free-delivery threshold.
 * Throws when settings cannot be loaded; callers must then treat delivery as unknown.
 */
export async function getDeliveryCharges(): Promise<DeliveryCharges> {
  const settings = await getSettings();
  const dc = (parseSetting(settings.delivery_charges) || {}) as Partial<Record<keyof DeliveryCharges, unknown>>;
  const free = Number(dc.freeDeliveryMinAmount ?? 0);
  return {
    insideDhaka: Number(dc.insideDhaka ?? 80),
    suburbDhaka: Number(dc.suburbDhaka ?? 100),
    outsideDhaka: Number(dc.outsideDhaka ?? 130),
    freeDeliveryMinAmount: free > 0 ? free : undefined,
  };
}

/** Business contact details saved in admin → Content → Contact. `null` when not configured. */
export async function getContactInfo(): Promise<ContactInfo | null> {
  const settings = await getSettings();
  const parsed = parseSetting(settings.contact_info) as Partial<ContactInfo> | null;
  if (!parsed || typeof parsed !== 'object') return null;
  const info: ContactInfo = {
    phone: String(parsed.phone || '').trim(),
    email: String(parsed.email || '').trim(),
    address: String(parsed.address || '').trim(),
    whatsapp: String(parsed.whatsapp || '').trim(),
    facebook: parsed.facebook ? String(parsed.facebook).trim() : undefined,
    instagram: parsed.instagram ? String(parsed.instagram).trim() : undefined,
    youtube: parsed.youtube ? String(parsed.youtube).trim() : undefined,
    tradeLicense: parsed.tradeLicense ? String(parsed.tradeLicense).trim() : undefined,
    dbid: parsed.dbid ? String(parsed.dbid).trim() : undefined,
    bin: parsed.bin ? String(parsed.bin).trim() : undefined,
    complaintContact: parsed.complaintContact ? String(parsed.complaintContact).trim() : undefined,
  };
  return info.phone || info.email || info.whatsapp || info.address ? info : null;
}

export interface FlashSaleConfig { title: string; endDate: string; isActive: boolean }

/** Admin-configured flash sale, or null. Countdown UIs must also check the end date is in the future. */
export async function getFlashSaleConfig(): Promise<FlashSaleConfig | null> {
  const settings = await getSettings();
  const fs = parseSetting(settings.flash_sale) as Partial<FlashSaleConfig> | null;
  if (!fs || typeof fs !== 'object') return null;
  return { title: String(fs.title || ''), endDate: String(fs.endDate || ''), isActive: fs.isActive === true };
}

export async function getTrustBarItems(): Promise<{ icon: string; text: string }[]> {
  const settings = await getSettings();
  const parsed = parseSetting(settings.trust_bar);
  return Array.isArray(parsed)
    ? (parsed as { icon: string; text: string }[]).filter((i) => i && typeof i.text === 'string' && i.text.trim())
    : [];
}

/** Raw coupon row as coupons.php lists it (snake_case, numbers as strings). */
interface RawCoupon {
  id: string | number; code: string; type?: string; value?: string | number;
  min_order_amount?: string | number | null; max_discount?: string | number | null;
  usage_limit?: string | number | null; used_count?: string | number | null;
  valid_from?: string; valid_to?: string; is_active?: string | number | boolean;
  productIds?: unknown;
}

export async function getCoupons(): Promise<Coupon[]> {
  try {
    const rows = await apiCall<RawCoupon[]>('coupons.php');
    // The admin page read these rows as if they were already camelCase, so every
    // coupon showed "Inactive", blank dates and 0 uses regardless of the truth.
    return (Array.isArray(rows) ? rows : []).map((r) => ({
      id: String(r.id),
      code: r.code,
      type: r.type === 'fixed' ? 'fixed' : 'percentage',
      value: Number(r.value ?? 0),
      minOrderAmount: Number(r.min_order_amount ?? 0) || undefined,
      maxDiscount: Number(r.max_discount ?? 0) || undefined,
      usageLimit: Number(r.usage_limit ?? 0) || undefined,
      usedCount: Number(r.used_count ?? 0),
      validFrom: String(r.valid_from ?? '').slice(0, 10),
      validTo: String(r.valid_to ?? '').slice(0, 10),
      isActive: Number(r.is_active ?? 0) === 1 || r.is_active === true,
      productIds: Array.isArray(r.productIds) ? r.productIds.map(String) : [],
    }));
  } catch {
    return [];
  }
}

export async function createCoupon(data: Record<string, unknown>): Promise<ApiMutationResult> {
  return apiCall('coupons.php', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateCoupon(id: number | string, data: Record<string, unknown>): Promise<ApiMutationResult> {
  return apiCall('coupons.php', { method: 'PUT', body: JSON.stringify({ id, ...data }) });
}

export async function deleteCoupon(id: number | string): Promise<ApiMutationResult> {
  return apiCall(`coupons.php?id=${id}`, { method: 'DELETE' });
}

/** Raw review row as returned by reviews.php. */
interface RawReview {
  id?: string | number;
  product_id?: string;
  customer_name?: string;
  rating?: string | number;
  comment?: string;
  is_verified?: boolean | number;
  created_at?: string;
}

/**
 * Approved reviews (reviews.php only returns status = 'approved' publicly).
 * This list is the single source for every rating summary on the storefront;
 * the admin-editable products.rating / review_count columns are not shown.
 */
export async function getReviews(): Promise<Review[]> {
  const raw = await apiCall<unknown>('reviews.php');
  return extractList(raw)
    .map((item) => item as RawReview)
    .map((r) => ({
      id: String(r.id),
      productId: String(r.product_id ?? ''),
      customerName: r.customer_name || '',
      rating: Math.round(Number(r.rating)),
      comment: r.comment || '',
      isVerified: Number(r.is_verified) === 1 || r.is_verified === true,
      createdAt: r.created_at || '',
    }))
    .filter((r) => r.rating >= 1 && r.rating <= 5);
}

export async function submitReview(data: { productId: string; customerName: string; email: string; rating: number; comment: string }): Promise<ApiMutationResult> {
  return apiCall('reviews.php', { method: 'POST', body: JSON.stringify(data) });
}


// ─── File Upload ───

export async function uploadImage(file: File): Promise<{ url: string; filename: string }> {
  const formData = new FormData();
  const fieldName = file.type.startsWith('video/') ? 'video' : 'image';
  formData.append(fieldName, file);

  const startTime = Date.now();
  const debugEntry: ApiDebugEntry = {
    id: `upload-${Date.now()}`,
    timestamp: new Date().toISOString(),
    method: 'POST',
    url: `${API_BASE}/upload.php`,
    requestBody: { fileName: file.name, fileSize: file.size, fileType: file.type },
    status: 0,
    responseBody: null,
    duration: 0,
  };

  try {
    const res = await authFetch(`${API_BASE}/upload.php`, {
      method: 'POST',
      body: formData,
    });

    const rawBody = await res.text();
    debugEntry.status = res.status;
    debugEntry.duration = Date.now() - startTime;

    if (isRawPhpSourceResponse(rawBody)) {
      debugEntry.error = 'PHP not executing on server';
      debugEntry.responseBody = rawBody.substring(0, 500);
      addDebugEntry(debugEntry);
      throw getPhpExecutionError();
    }

    let parsed: unknown = null;
    if (rawBody) {
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        parsed = null;
      }
    }

    debugEntry.responseBody = parsed || rawBody?.substring(0, 1000);

    const parsedError = asRecord(parsed).error;
    const parsedErrorMsg = typeof parsedError === 'string' ? parsedError : '';

    if (!res.ok) {
      debugEntry.error = parsedErrorMsg || `Upload failed (${res.status})`;
      addDebugEntry(debugEntry);
      throw new Error(parsedErrorMsg || `Upload failed with status ${res.status}`);
    }

    if (!parsed) {
      debugEntry.error = 'Server returned invalid JSON';
      addDebugEntry(debugEntry);
      throw new Error('Server returned invalid JSON');
    }

    addDebugEntry(debugEntry);
    return parsed as { url: string; filename: string };
  } catch (err) {
    if (!debugEntry.error) {
      debugEntry.error = err instanceof Error ? err.message : 'Network error';
      debugEntry.duration = Date.now() - startTime;
      addDebugEntry(debugEntry);
    }
    throw err;
  }
}

// ─── Auth ───

/** Authenticated admin user returned by the login endpoint. */
export interface AuthUser {
  id: number | string;
  email?: string;
  name?: string;
  role?: AdminRole;
}

export async function adminLogin(email: string, password: string, mfaCode = '', recoveryCode = ''): Promise<{ success: boolean; token?: string; user: AuthUser; expiresAt?: number }> {
  // The backend sets the httpOnly session cookie on success; the token is no
  // longer returned in JSON (stage 3) and is never stored client-side.
  // mfaCode/recoveryCode are only sent when the account has 2FA enabled and
  // the server answered the first attempt with mfaRequired.
  return apiCall<{ success: boolean; token?: string; user: AuthUser; expiresAt?: number }>('auth.php', { method: 'POST', body: JSON.stringify({ action: 'login', email, password, ...(mfaCode ? { mfaCode } : {}), ...(recoveryCode ? { recoveryCode } : {}) }) });
}

export async function verifyToken(): Promise<{ valid: boolean; expiresAt?: number }> {
  // Session is identified by the httpOnly cookie (sent via credentials: 'include').
  // Verify only syncs expiry; the session is capped at 5 hours from login.
  try {
    const result = await apiCall<{ valid?: boolean; expiresAt?: number }>('auth.php', { method: 'POST', body: JSON.stringify({ action: 'verify' }) });
    return { valid: result.valid === true, expiresAt: result.expiresAt };
  } catch { return { valid: false }; }
}

// ─── Admin 2FA (Google Authenticator / TOTP) ───
export interface MfaStatus { enrolled: boolean; status: string; locked: boolean; recoveryRemaining: number }
export async function getMfaStatus(): Promise<MfaStatus> {
  const r = await apiCall<{ success: boolean; data: MfaStatus }>('admin/mfa.php');
  return r.data;
}
export async function beginMfaEnroll(): Promise<{ secret: string; otpauth: string }> {
  const r = await apiCall<{ success: boolean; data: { secret: string; otpauth: string } }>('admin/mfa.php', { method: 'POST', body: JSON.stringify({ action: 'begin_enroll' }) });
  return r.data;
}
export async function confirmMfaEnroll(code: string): Promise<{ recoveryCodes: string[] }> {
  const r = await apiCall<{ success: boolean; data: { recoveryCodes: string[] } }>('admin/mfa.php', { method: 'POST', body: JSON.stringify({ action: 'confirm_enroll', code }) });
  return r.data;
}
export async function regenerateMfaRecovery(code: string): Promise<{ recoveryCodes: string[] }> {
  const r = await apiCall<{ success: boolean; data: { recoveryCodes: string[] } }>('admin/mfa.php', { method: 'POST', body: JSON.stringify({ action: 'regenerate_recovery', code }) });
  return r.data;
}
export async function disableMfa(code: string, recoveryCode = ''): Promise<void> {
  await apiCall('admin/mfa.php', { method: 'POST', body: JSON.stringify({ action: 'disable', code, recoveryCode }) });
}

export async function adminLogout(): Promise<void> {
  try { await apiCall('auth.php', { method: 'POST', body: JSON.stringify({ action: 'logout' }) }); } catch (e) { console.error('[App] Error:', e); }
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<ApiMutationResult & { sessionsEnded?: number }> {
  return apiCall('auth.php', { method: 'POST', body: JSON.stringify({ action: 'change_password', currentPassword, newPassword }) });
}

export type AdminRole = 'admin' | 'moderator' | 'viewer';

export interface AdminUser {
  id: number;
  name: string;
  email: string;
  role: AdminRole;
  is_active: number;
  created_at: string;
}

export async function getAdminUsers(): Promise<AdminUser[]> {
  const result = await apiCall<{ success: boolean; users: AdminUser[] }>('admin/users.php');
  return result.users || [];
}

export async function createAdminUser(data: { name: string; email: string; role: AdminRole; password?: string }): Promise<ApiMutationResult> {
  return apiCall('admin/users.php', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateAdminUser(data: { id: number; name: string; email: string; role: AdminRole; isActive: boolean; password?: string }): Promise<ApiMutationResult> {
  return apiCall('admin/users.php', { method: 'POST', body: JSON.stringify({ ...data, action: 'update', _method: 'PUT' }) });
}

export async function deleteAdminUser(id: number): Promise<ApiMutationResult> {
  return apiCall('admin/users.php', { method: 'POST', body: JSON.stringify({ id, action: 'delete' }) });
}

export async function sendResetCode(email: string): Promise<ApiMutationResult> {
  return apiCall('admin/forgot-password.php', { method: 'POST', body: JSON.stringify({ email }) });
}

export async function verifyResetCode(email: string, code: string): Promise<ApiMutationResult> {
  return apiCall('admin/verify-reset.php', { method: 'POST', body: JSON.stringify({ email, code }) });
}

export async function resetPassword(resetToken: string, newPassword: string): Promise<ApiMutationResult> {
  return apiCall('admin/reset-password.php', { method: 'POST', body: JSON.stringify({ resetToken, newPassword }) });
}
