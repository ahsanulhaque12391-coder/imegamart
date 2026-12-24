/**
 * Centralized GA4 Enhanced Ecommerce dataLayer utility.
 *
 * All events follow the GA4 / GTM Enhanced Ecommerce spec exactly.
 * This file is SSR-safe — every access to `window` is guarded.
 *
 * GTM picks up these events automatically.
 * FB Pixel & gtag are fired separately in pixelEvents.ts.
 */

// ── Types ──

import { customerEmail, isShopPhone } from '@/lib/shopIdentity';

export interface GA4Item {
  item_id: string;
  item_name: string;
  item_category?: string;
  item_variant?: string;
  price: number;
  quantity: number;
  discount?: number;
  coupon?: string;
  index?: number;
  item_list_id?: string;
  item_list_name?: string;
}

export interface UserData {
  email?: string;
  phone_number?: string;
  first_name?: string;
  last_name?: string;
  city?: string;
  country?: string;
}

// ── Core push function ──

// Meta/TikTok event id of the push in progress. A pixel tag in GTM passes it
// as eventID so Meta deduplicates it against the same event sent by CAPI.
let currentEventId: string | undefined;

export function withEventId(eventId: string, push: () => void) {
  currentEventId = eventId;
  try {
    push();
  } finally {
    currentEventId = undefined;
  }
}

function ensureDataLayer(): Record<string, unknown>[] {
  if (typeof window === 'undefined') return [];
  window.dataLayer = window.dataLayer || [];
  return window.dataLayer;
}

// The address and title Google's tags were last told.
let toldPage = '';

/**
 * Generic, scalable push function.
 * Clears the ecommerce object before every push.
 */
export function pushDataLayerEvent(
  eventName: string,
  payload: Record<string, unknown> = {},
) {
  const dl = ensureDataLayer();
  if (typeof window === 'undefined') return;

  // GTM keeps the last ecommerce object: without this a WhatsApp click carried the products of the
  // list seen before it.
  dl.push({ ecommerce: null });
  // GTM's dataLayer model keeps the last user_data forever: without this,
  // every later event (PageView included) re-sends the checkout customer's
  // email/phone, and Meta reports one duplicate identity for all visitors.
  if (!('user_data' in payload)) {
    dl.push({ user_data: null });
  }

  // The GA4 tags take the page's address from the browser at the moment they run, and Google's container
  // starts with the visitor's first touch. When that is a tap leading to another page, the visit would begin
  // there, without the utm_ words of the ad. So each event says which page it belongs to.
  const page = { page_location: String(payload.page_location ?? window.location.href), page_title: String(payload.page_title ?? document.title) };
  if (window.gtag && toldPage !== JSON.stringify(page)) {
    toldPage = JSON.stringify(page);
    window.gtag('set', page);
  }

  dl.push({
    event: eventName,
    ...(currentEventId && { event_id: currentEventId }),
    // Fresh page context on every push: GTM otherwise reads the page_title
    // persisted from the previous page_view (home title on product/checkout).
    // A caller that knows the real title (view_item) overrides via payload.
    page_title: document.title,
    page_path: window.location.pathname + window.location.search,
    page_location: window.location.href,
    ...payload,
  });

  // Debug log in development
  if (import.meta.env.DEV) {
    console.log(
      `%c[dataLayer] ${eventName}`,
      'color:#6366f1;font-weight:bold',
      payload,
    );
  }
}

// ── Helper: build a GA4 item from our Product type ──

export function toGA4Item(
  product: { id: string; name: string; price: number; category?: string; originalPrice?: number },
  quantity = 1,
  extra: Partial<GA4Item> = {},
): GA4Item {
  const discount =
    product.originalPrice && product.originalPrice > product.price
      ? +(product.originalPrice - product.price).toFixed(2)
      : undefined;

  return {
    item_id: product.id,
    item_name: product.name,
    item_category: product.category || '',
    price: product.price,
    quantity,
    ...(discount !== undefined && { discount }),
    ...extra,
  };
}

// ── Helper: hash user data for Enhanced Conversions ──

function buildUserData(form: {
  name?: string;
  phone?: string;
  email?: string;
  district?: string;
}): UserData | undefined {
  if (!form.name && !form.phone && !form.email) return undefined;
  // Under the shop's own number it is a test order: nothing typed with it is a customer's.
  if (isShopPhone(form.phone)) return undefined;

  const nameParts = (form.name || '').trim().split(/\s+/);
  const phoneDigits = (form.phone || '').replace(/[^0-9]/g, '');
  const email = customerEmail(form.email);

  return {
    ...(email && { email }),
    ...(form.phone && { phone_number: '+88' + phoneDigits.replace(/^88/, '') }),
    ...(nameParts[0] && { first_name: nameParts[0] }),
    ...(nameParts.length > 1 && { last_name: nameParts.slice(1).join(' ') }),
    ...(form.district && { city: form.district }),
    country: 'BD',
  };
}

// ──────────────────────────────────────────────
// Standard GA4 Enhanced Ecommerce Events
// ──────────────────────────────────────────────

/** 1. view_item_list — product category / search results viewed */
export function dlViewItemList(
  listId: string,
  listName: string,
  items: GA4Item[],
) {
  pushDataLayerEvent('view_item_list', {
    ecommerce: {
      item_list_id: listId,
      item_list_name: listName,
      items: items.map((item, idx) => ({
        ...item,
        index: item.index ?? idx,
        item_list_id: listId,
        item_list_name: listName,
      })),
    },
  });
}

/** 2. select_item — product clicked from a list */
export function dlSelectItem(
  listId: string,
  listName: string,
  item: GA4Item,
) {
  pushDataLayerEvent('select_item', {
    ecommerce: {
      item_list_id: listId,
      item_list_name: listName,
      items: [{ ...item, item_list_id: listId, item_list_name: listName }],
    },
  });
}

/** 3. view_item — single product page */
export function dlViewItem(item: GA4Item, currency = 'BDT') {
  pushDataLayerEvent('view_item', {
    // Helmet sets the product <title> after this effect; name it explicitly
    // so the event never carries the previous page's title.
    page_title: `${item.item_name} | I Mega Mart`,
    ecommerce: {
      currency,
      value: item.price * item.quantity,
      items: [item],
    },
  });
}

/** 4. add_to_cart */
export function dlAddToCart(items: GA4Item[], value: number, currency = 'BDT') {
  pushDataLayerEvent('add_to_cart', {
    ecommerce: {
      currency,
      value,
      items,
    },
  });
}

/** 5. remove_from_cart */
export function dlRemoveFromCart(items: GA4Item[], value: number, currency = 'BDT') {
  pushDataLayerEvent('remove_from_cart', {
    ecommerce: {
      currency,
      value,
      items,
    },
  });
}

/** 6. view_cart */
export function dlViewCart(items: GA4Item[], value: number, currency = 'BDT') {
  pushDataLayerEvent('view_cart', {
    ecommerce: {
      currency,
      value,
      items,
    },
  });
}

/** 7. begin_checkout — Enhanced Conversions with user_data */
export function dlBeginCheckout(
  items: GA4Item[],
  value: number,
  coupon?: string,
  userData?: { name?: string; phone?: string; email?: string; district?: string },
  currency = 'BDT',
) {
  pushDataLayerEvent('begin_checkout', {
    ecommerce: {
      currency,
      value,
      ...(coupon && { coupon }),
      items,
    },
    ...(userData && { user_data: buildUserData(userData) }),
  });
}

/** 8. add_shipping_info */
export function dlAddShippingInfo(
  items: GA4Item[],
  value: number,
  shippingTier: string,
  currency = 'BDT',
) {
  pushDataLayerEvent('add_shipping_info', {
    ecommerce: {
      currency,
      value,
      shipping_tier: shippingTier,
      items,
    },
  });
}

/** 9. add_payment_info */
export function dlAddPaymentInfo(
  items: GA4Item[],
  value: number,
  paymentType: string,
  currency = 'BDT',
) {
  pushDataLayerEvent('add_payment_info', {
    ecommerce: {
      currency,
      value,
      payment_type: paymentType,
      items,
    },
  });
}

/** 10. purchase */
export function dlPurchase(
  transactionId: string,
  items: GA4Item[],
  value: number,
  shipping: number,
  coupon?: string,
  userData?: { name?: string; phone?: string; email?: string; district?: string },
  currency = 'BDT',
) {
  pushDataLayerEvent('purchase', {
    ecommerce: {
      transaction_id: transactionId,
      // Caller passes the order total (goods - discount + delivery), the
      // same value Meta/TikTok Purchase carries. `shipping` is its own field.
      value,
      currency,
      shipping,
      tax: 0,
      ...(coupon && { coupon }),
      items,
    },
    ...(userData && { user_data: buildUserData(userData) }),
  });
}

// ── Utility events ──

/** Page view — for SPA route changes */
export function dlPageView(path: string, title: string) {
  pushDataLayerEvent('page_view', {
    page_path: path,
    page_title: title,
    page_location: typeof window !== 'undefined' ? window.location.href : '',
  });
}

/** Search */
export function dlSearch(searchTerm: string) {
  pushDataLayerEvent('search', { search_term: searchTerm });
}

// Re-export helper
export { buildUserData };
