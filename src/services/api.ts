/**
 * Central API Service Layer
 * Connects React frontend to PHP/MySQL backend
 * All data flows through backend API — no localStorage fallbacks
 */

import type { Product, Category, Coupon, Review, HeroSlide, DeliveryCharges, ContactInfo, PromoBanner } from '@/types';
import { demoProducts, demoCategories, demoHeroSlides, demoReviews, demoTrustBar, demoFlashSaleConfig } from '@/lib/demoData';
import { defaultPromoBanners, mergePromoBanners } from '@/lib/promoBanners';
import { authFetch } from '@/lib/apiFetch';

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
  return new Error('এই environment-এ PHP API execute হচ্ছে না, তাই product save হবে না। Live PHP hosting-এ test করুন বা latest frontend publish/update দিন।');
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

async function apiCall<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const url = `${API_BASE}/${endpoint}`;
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
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options?.headers,
      },
    });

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
      const bodyErr = asRecord(body).error;
      const errMsg = (typeof bodyErr === 'string' && bodyErr) || (rawBody ? `API error ${res.status}` : 'Server returned empty response');
      addDebugEntry({ id: entryId, timestamp: new Date().toISOString(), method: options?.method || 'GET', url, requestBody: requestBodyParsed, status, responseBody: body || rawBody.slice(0, 500), error: errMsg, duration: Date.now() - startTime });
      throw new Error(errMsg);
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
      // Network error — fetch itself failed
      const message = err instanceof Error ? err.message : 'Network error';
      addDebugEntry({ id: entryId, timestamp: new Date().toISOString(), method: options?.method || 'GET', url, requestBody: requestBodyParsed, status: null, error: message, duration: Date.now() - startTime });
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
  price?: string | number;
  original_price?: string | number; originalPrice?: string | number;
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
}

function mapApiProduct(p: RawProduct): Product {
  const images = normalizeStringArray(p.images).map(normalizeImageUrl);

  return {
    id: String(p.id || ''), name: p.name || '', slug: p.slug || '', description: p.description || '',
    shortDescription: p.short_description || p.shortDescription || undefined,
    price: Number(p.price) || 0, originalPrice: p.original_price != null ? Number(p.original_price) : (p.originalPrice != null ? Number(p.originalPrice) : undefined),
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
  };
}

// ─── Products ───

export async function getProducts(opts?: { category?: string; search?: string; slug?: string }): Promise<Product[]> {
  try {
    const params = new URLSearchParams();
    if (opts?.category) params.set('category', opts.category);
    if (opts?.search) params.set('search', opts.search);
    if (opts?.slug) params.set('slug', opts.slug);
    const res = await apiCall<unknown>(`products.php?${params}`);
    return extractList(res).map((item) => mapApiProduct(item as RawProduct));
  } catch (error) {
    console.warn('Products API unavailable, using demo data:', error instanceof Error ? error.message : error);
    let products = demoProducts;
    if (opts?.category) products = products.filter(p => p.categorySlug === opts.category);
    if (opts?.search) products = products.filter(p => p.name.toLowerCase().includes(opts.search!.toLowerCase()));
    if (opts?.slug) products = products.filter(p => p.slug === opts.slug);
    return products;
  }
}

export async function getProductBySlug(slug: string): Promise<Product | null> {
  const products = await getProducts({ slug });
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

export async function getCategories(): Promise<Category[]> {
  try {
    const res = await apiCall<unknown>('categories.php');
    return extractList(res).map((item) => mapApiCategory(item as RawCategory));
  } catch {
    return demoCategories;
  }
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
  return apiCall('orders.php', { method: 'POST', body: JSON.stringify(data) });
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
  _settingsInFlight = apiCall<Record<string, unknown>>(`settings.php?_t=${Date.now()}`)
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

// ─── Convenience Settings Getters ───

export async function getHeroSlides(): Promise<HeroSlide[]> {
  try {
    const settings = await getSettings();
    const slides = settings.hero_slides;
    if (typeof slides === 'string') return JSON.parse(slides);
    return Array.isArray(slides) ? slides : demoHeroSlides;
  } catch {
    return demoHeroSlides;
  }
}

export async function getPromoBanners(): Promise<PromoBanner[]> {
  try {
    const settings = await getSettings();
    return mergePromoBanners(settings.promo_banners);
  } catch {
    return defaultPromoBanners.map((banner) => ({ ...banner }));
  }
}

export async function getDeliveryCharges(): Promise<DeliveryCharges> {
  try {
    const settings = await getSettings();
    const dc = settings.delivery_charges;
    const parsed = typeof dc === 'string' ? JSON.parse(dc) : dc;
    return parsed || { insideDhaka: 60, outsideDhaka: 120, freeDeliveryMinAmount: 2000 };
  } catch {
    return { insideDhaka: 60, outsideDhaka: 120, freeDeliveryMinAmount: 2000 };
  }
}

export async function getContactInfo(): Promise<ContactInfo> {
  try {
    const settings = await getSettings();
    const ci = settings.contact_info;
    const parsed = typeof ci === 'string' ? JSON.parse(ci) : ci;
    return parsed || { phone: '+880 1318-736644', email: 'info@imegamartbd.com', address: 'ঢাকা, বাংলাদেশ', whatsapp: '8801318736644' };
  } catch {
    return { phone: '+880 1318-736644', email: 'info@imegamartbd.com', address: 'ঢাকা, বাংলাদেশ', whatsapp: '8801318736644' };
  }
}

export async function getFlashSaleConfig(): Promise<{ title: string; endDate: string; isActive: boolean } | null> {
  try {
    const settings = await getSettings();
    const fs = settings.flash_sale;
    if (typeof fs === 'string') return JSON.parse(fs);
    return (fs as { title: string; endDate: string; isActive: boolean } | null) || demoFlashSaleConfig;
  } catch {
    return demoFlashSaleConfig;
  }
}

export async function getTrustBarItems(): Promise<{ icon: string; text: string }[]> {
  try {
    const settings = await getSettings();
    const tb = settings.trust_bar;
    const parsed = typeof tb === 'string' ? JSON.parse(tb) : tb;
    return Array.isArray(parsed) ? parsed : demoTrustBar;
  } catch {
    return demoTrustBar;
  }
}

export async function getCoupons(): Promise<Coupon[]> {
  try {
    const coupons = await apiCall<Coupon[]>('coupons.php');
    return coupons;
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

export async function getReviews(): Promise<Review[]> {
  try {
    const raw = await apiCall<RawReview[]>('reviews.php');
    if (Array.isArray(raw) && raw.length > 0) {
      return raw.map((r) => ({
        id: String(r.id),
        productId: r.product_id || '',
        customerName: r.customer_name || '',
        rating: Number(r.rating) || 5,
        comment: r.comment || '',
        isVerified: !!r.is_verified || Number(r.is_verified) === 1,
        createdAt: r.created_at || new Date().toISOString(),
      }));
    }
    return demoReviews;
  } catch {
    return demoReviews;
  }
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

export async function adminLogin(email: string, password: string): Promise<{ success: boolean; token?: string; user: AuthUser }> {
  // The backend sets the httpOnly session cookie on success; the token is no
  // longer returned in JSON (stage 3) and is never stored client-side.
  return apiCall<{ success: boolean; token?: string; user: AuthUser }>('auth.php', { method: 'POST', body: JSON.stringify({ action: 'login', email, password }) });
}

export async function verifyToken(): Promise<boolean> {
  // Session is identified by the httpOnly cookie (sent via credentials: 'include').
  try {
    const result = await apiCall<{ valid?: boolean }>('auth.php', { method: 'POST', body: JSON.stringify({ action: 'verify' }) });
    return result.valid === true;
  } catch { return false; }
}

export async function adminLogout(): Promise<void> {
  try { await apiCall('auth.php', { method: 'POST', body: JSON.stringify({ action: 'logout' }) }); } catch (e) { console.error('[App] Error:', e); }
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<ApiMutationResult> {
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
