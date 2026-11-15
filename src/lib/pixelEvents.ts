import { getTrackingConfig } from '@/lib/trackingConfig';
import { generateEventId } from '@/lib/eventId';
import { sendServerSideEvent } from '@/lib/serverTracking';
import {
  dlViewItem, dlAddToCart, dlBeginCheckout, pushDataLayerEvent,
  dlAddPaymentInfo, dlPurchase, dlRemoveFromCart, dlViewCart,
  dlViewItemList, dlSelectItem, dlAddShippingInfo,
  dlSearch,
  withEventId,
  toGA4Item,
  type GA4Item,
} from '@/lib/dataLayer';

// --- Facebook Pixel helpers ---

function fbq(...args: unknown[]) {
  if (typeof window !== 'undefined' && typeof window.fbq === 'function') {
    window.fbq(...args);
  }
}

function getFbTrackOpts(eventId: string) {
  const config = getTrackingConfig();
  const opts: Record<string, string> = { eventID: eventId };
  if (config.fbTestEventCode) opts.test_event_code = config.fbTestEventCode;
  return opts;
}

// --- GA4 helpers ---

function gtag(...args: unknown[]) {
  if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
    window.gtag(...args);
  }
}

// --- TikTok helpers ---

function ttq(event: string, params?: Record<string, unknown>, opts?: Record<string, unknown>) {
  if (typeof window !== 'undefined' && typeof window.ttq !== 'undefined') {
    window.ttq.track(event, params || {}, opts || {});
  }
}

// TikTok wants a content_id on every commerce event, or Events Manager flags it.
const ttContents = (items: GA4Item[]) =>
  items.map(i => ({ content_id: i.item_id, content_type: 'product', content_name: i.item_name, quantity: i.quantity, price: i.price }));

// ── Dev logging ──

function logEvent(name: string, data?: unknown) {
  if (import.meta.env.DEV) {
    console.log(`%c[Tracking] ${name}`, 'color:#6366f1;font-weight:bold', data);
  }
}

// ── Re-export for convenience ──

export { toGA4Item, dlViewItemList, dlSelectItem, dlViewCart, dlAddShippingInfo };
export type { GA4Item };

// --- Tracking functions ---

/** 1. Search */
export function trackSearch(query: string) {
  const config = getTrackingConfig();
  const eventId = generateEventId();
  logEvent('Search', { query });

  withEventId(eventId, () => dlSearch(query));

  if (config.fbPixelEnabled && config.fbPixelId) {
    fbq('track', 'Search', {
      search_string: query,
      content_category: 'product',
    }, getFbTrackOpts(eventId));
  }

  if (config.ga4Enabled && config.ga4Id) {
    gtag('event', 'search', { search_term: query });
  }

  if (config.tiktokPixelEnabled && config.tiktokPixelId) {
    ttq('Search', { query }, { event_id: eventId });
  }

  sendServerSideEvent('Search', eventId, undefined, { search_string: query });
}

/** 2. view_item_list */
export function trackViewItemList(listId: string, listName: string, products: { id: string; name: string; price: number; category?: string }[]) {
  const config = getTrackingConfig();
  const eventId = generateEventId();
  const ga4Items = products.slice(0, 20).map((p, idx) => toGA4Item(p, 1, { index: idx }));
  logEvent('ViewItemList', { listId, listName, count: products.length });

  withEventId(eventId, () => dlViewItemList(listId, listName, ga4Items));

  if (config.fbPixelEnabled && config.fbPixelId) {
    // Use trackCustom to avoid clashing with product-level ViewContent
    fbq('trackCustom', 'ViewItemList', {
      content_type: 'product_group',
      content_category: listName,
      content_ids: ga4Items.slice(0, 10).map(i => i.item_id),
      contents: ga4Items.slice(0, 10).map(i => ({ id: i.item_id, quantity: 1 })),
    }, getFbTrackOpts(eventId));
  }

  if (config.ga4Enabled && config.ga4Id) {
    gtag('event', 'view_item_list', {
      item_list_id: listId,
      item_list_name: listName,
      items: ga4Items,
    });
  }

  if (config.tiktokPixelEnabled && config.tiktokPixelId) {
    ttq('ViewItemList', {
      content_type: 'product',
      contents: ttContents(ga4Items.slice(0, 10)),
    }, { event_id: eventId });
  }

  // Not ViewContent: a list view would mark every visitor as a viewer of ten products.
  sendServerSideEvent('ViewItemList', eventId, undefined, {
    content_ids: products.slice(0, 10).map(p => p.id),
    value: products.reduce((s, p) => s + p.price, 0),
    currency: 'BDT',
  });
}

/** 3. view_item — Product detail page */
export function trackViewContent(product: { id: string; name: string; price: number; category?: string; originalPrice?: number }) {
  const config = getTrackingConfig();
  const item = toGA4Item(product);
  const eventId = generateEventId();
  logEvent('ViewContent', product);

  withEventId(eventId, () => dlViewItem(item));

  if (config.fbPixelEnabled && config.fbPixelId) {
    fbq('track', 'ViewContent', {
      content_ids: [product.id],
      content_name: product.name,
      content_type: 'product_group',
      content_category: product.category || '',
      value: product.price,
      currency: 'BDT',
    }, getFbTrackOpts(eventId));
  }

  if (config.ga4Enabled && config.ga4Id) {
    gtag('event', 'view_item', {
      currency: 'BDT',
      value: product.price,
      items: [item],
    });
  }

  if (config.tiktokPixelEnabled && config.tiktokPixelId) {
    ttq('ViewContent', {
      content_id: product.id,
      content_name: product.name,
      content_type: 'product',
      value: product.price,
      currency: 'BDT',
    }, { event_id: eventId });
  }

  sendServerSideEvent('ViewContent', eventId, undefined, {
    value: product.price,
    currency: 'BDT',
    content_ids: [product.id],
  });
}

/** 3b. "Order on WhatsApp" click. Meta standard event Contact; product is optional (floating button). */
export function trackContact(product?: { id: string; name: string; price: number }) {
  const config = getTrackingConfig();
  const eventId = generateEventId();
  logEvent('Contact', product ?? {});
  const cd = product
    ? { content_ids: [product.id], content_name: product.name, content_type: 'product_group', value: product.price, currency: 'BDT' }
    : {};

  withEventId(eventId, () => pushDataLayerEvent('contact_whatsapp', product ? { items: [toGA4Item(product)] } : {}));

  if (config.fbPixelEnabled && config.fbPixelId) fbq('track', 'Contact', cd, getFbTrackOpts(eventId));
  if (config.ga4Enabled && config.ga4Id) gtag('event', 'contact_whatsapp', product ? { currency: 'BDT', value: product.price, items: [toGA4Item(product)] } : {});
  if (config.tiktokPixelEnabled && config.tiktokPixelId) {
    ttq('Contact', product ? { content_id: product.id, content_name: product.name, content_type: 'product', value: product.price, currency: 'BDT' } : {}, { event_id: eventId });
  }
  sendServerSideEvent('Contact', eventId, undefined, product ? { content_ids: [product.id], value: product.price, currency: 'BDT' } : undefined);
}

/** 4. add_to_cart */
export function trackAddToCart(
  product: { id: string; name: string; price: number; category?: string; originalPrice?: number },
  quantity: number,
  variant?: string,
) {
  const config = getTrackingConfig();
  const item = toGA4Item(product, quantity, variant ? { item_variant: variant } : {});
  const value = product.price * quantity;
  const eventId = generateEventId();
  logEvent('AddToCart', { product: product.name, quantity, value });

  withEventId(eventId, () => dlAddToCart([item], value));

  if (config.fbPixelEnabled && config.fbPixelId) {
    fbq('track', 'AddToCart', {
      content_ids: [product.id],
      content_name: product.name,
      content_type: 'product_group',
      value,
      currency: 'BDT',
      contents: [{ id: product.id, quantity }],
    }, getFbTrackOpts(eventId));
  }

  if (config.ga4Enabled && config.ga4Id) {
    gtag('event', 'add_to_cart', {
      currency: 'BDT',
      value,
      items: [item],
    });
  }

  if (config.tiktokPixelEnabled && config.tiktokPixelId) {
    ttq('AddToCart', {
      content_id: product.id,
      content_name: product.name,
      content_type: 'product',
      value,
      currency: 'BDT',
      quantity,
    }, { event_id: eventId });
  }

  sendServerSideEvent('AddToCart', eventId, undefined, {
    value,
    currency: 'BDT',
    content_ids: [product.id],
    contents: [{ id: product.id, quantity }],
  });
}

/** 5. remove_from_cart — fires on all platforms + CAPI */
export function trackRemoveFromCart(
  product: { id: string; name: string; price: number; category?: string },
  quantity: number,
) {
  const config = getTrackingConfig();
  const item = toGA4Item(product, quantity);
  const value = product.price * quantity;
  const eventId = generateEventId();
  logEvent('RemoveFromCart', { product: product.name, quantity });

  withEventId(eventId, () => dlRemoveFromCart([item], value));

  if (config.fbPixelEnabled && config.fbPixelId) {
    fbq('trackCustom', 'RemoveFromCart', {
      content_ids: [product.id],
      content_name: product.name,
      value,
      currency: 'BDT',
    }, getFbTrackOpts(eventId));
  }

  if (config.ga4Enabled && config.ga4Id) {
    gtag('event', 'remove_from_cart', {
      currency: 'BDT',
      value,
      items: [item],
    });
  }

  if (config.tiktokPixelEnabled && config.tiktokPixelId) {
    ttq('RemoveFromCart', {
      content_id: product.id,
      value,
      currency: 'BDT',
    }, { event_id: eventId });
  }

  // Server-side for RemoveFromCart
  sendServerSideEvent('RemoveFromCart', eventId, undefined, {
    value,
    currency: 'BDT',
    content_ids: [product.id],
  });
}

/** 6. view_cart — now with CAPI */
export function trackViewCart(items: GA4Item[], value: number) {
  const config = getTrackingConfig();
  const eventId = generateEventId();
  logEvent('ViewCart', { items: items.length, value });

  withEventId(eventId, () => dlViewCart(items, value));

  if (config.fbPixelEnabled && config.fbPixelId) {
    fbq('trackCustom', 'ViewCart', {
      content_ids: items.map(i => i.item_id),
      value,
      currency: 'BDT',
      num_items: items.reduce((s, i) => s + i.quantity, 0),
    }, getFbTrackOpts(eventId));
  }

  if (config.ga4Enabled && config.ga4Id) {
    gtag('event', 'view_cart', { currency: 'BDT', value, items });
  }

  if (config.tiktokPixelEnabled && config.tiktokPixelId) {
    // Same name as the server copy, so TikTok can pair the two by event_id.
    ttq('ViewCart', {
      content_type: 'product',
      contents: ttContents(items),
      value,
      currency: 'BDT',
    }, { event_id: eventId });
  }

  sendServerSideEvent('ViewCart', eventId, undefined, {
    value,
    currency: 'BDT',
    content_ids: items.map(i => i.item_id),
    num_items: items.reduce((s, i) => s + i.quantity, 0),
  });
}

/** 7. begin_checkout — Enhanced Conversions */
export function trackInitiateCheckout(
  totalValue: number,
  numItems: number,
  items: GA4Item[],
  coupon?: string,
  userData?: { name?: string; phone?: string; email?: string; district?: string },
) {
  const config = getTrackingConfig();
  const eventId = generateEventId();
  logEvent('InitiateCheckout', { totalValue, numItems });

  withEventId(eventId, () => dlBeginCheckout(items, totalValue, coupon, userData));

  if (config.fbPixelEnabled && config.fbPixelId) {
    fbq('track', 'InitiateCheckout', {
      content_ids: items.map(i => i.item_id),
      content_type: 'product_group',
      value: totalValue,
      currency: 'BDT',
      num_items: numItems,
      contents: items.map(i => ({ id: i.item_id, quantity: i.quantity })),
    }, getFbTrackOpts(eventId));
  }

  if (config.ga4Enabled && config.ga4Id) {
    gtag('event', 'begin_checkout', {
      currency: 'BDT',
      value: totalValue,
      items,
    });
  }

  if (config.tiktokPixelEnabled && config.tiktokPixelId) {
    ttq('InitiateCheckout', {
      content_type: 'product',
      contents: ttContents(items),
      value: totalValue,
      currency: 'BDT',
      quantity: numItems,
    }, { event_id: eventId });
  }

  sendServerSideEvent('InitiateCheckout', eventId, userData, {
    value: totalValue,
    currency: 'BDT',
    num_items: numItems,
    content_ids: items.map(i => i.item_id),
    contents: items.map(i => ({ id: i.item_id, quantity: i.quantity })),
  });
}

/** 8. add_shipping_info — now fires CAPI too */
export function trackAddShippingInfo(items: GA4Item[], value: number, shippingTier: string, userData?: { name?: string; phone?: string; email?: string; district?: string }) {
  const config = getTrackingConfig();
  const eventId = generateEventId();
  logEvent('AddShippingInfo', { shippingTier, value });

  withEventId(eventId, () => dlAddShippingInfo(items, value, shippingTier));

  if (config.fbPixelEnabled && config.fbPixelId) {
    fbq('trackCustom', 'AddShippingInfo', {
      value,
      currency: 'BDT',
      content_category: shippingTier,
    }, getFbTrackOpts(eventId));
  }

  if (config.ga4Enabled && config.ga4Id) {
    gtag('event', 'add_shipping_info', {
      currency: 'BDT',
      value,
      shipping_tier: shippingTier,
      items,
    });
  }

  if (config.tiktokPixelEnabled && config.tiktokPixelId) {
    ttq('AddShippingInfo', {
      content_type: 'product',
      contents: ttContents(items),
      value,
      currency: 'BDT',
    }, { event_id: eventId });
  }

  sendServerSideEvent('AddShippingInfo', eventId, userData, {
    value,
    currency: 'BDT',
    content_ids: items.map(i => i.item_id),
  });
}

/** 9. add_payment_info */
export function trackAddPaymentInfo(totalValue: number, paymentType: string, items: GA4Item[], userData?: { name?: string; phone?: string; email?: string }) {
  const config = getTrackingConfig();
  const eventId = generateEventId();
  logEvent('AddPaymentInfo', { paymentType, totalValue });

  withEventId(eventId, () => dlAddPaymentInfo(items, totalValue, paymentType));

  if (config.fbPixelEnabled && config.fbPixelId) {
    fbq('track', 'AddPaymentInfo', {
      value: totalValue,
      currency: 'BDT',
      content_category: paymentType,
    }, getFbTrackOpts(eventId));
  }

  if (config.ga4Enabled && config.ga4Id) {
    gtag('event', 'add_payment_info', {
      currency: 'BDT',
      value: totalValue,
      payment_type: paymentType,
      items,
    });
  }

  if (config.tiktokPixelEnabled && config.tiktokPixelId) {
    ttq('AddPaymentInfo', {
      content_type: 'product',
      contents: ttContents(items),
      value: totalValue,
      currency: 'BDT',
    }, { event_id: eventId });
  }

  sendServerSideEvent('AddPaymentInfo', eventId, userData, {
    value: totalValue,
    currency: 'BDT',
    content_ids: items.map(i => i.item_id),
  });
}

/**
 * 10. purchase: the browser copy of a Purchase the server has already minted
 * (orders.php returns purchaseEligible + eventId for an accepted COD order).
 * It reuses the server's event id so the platforms count the two copies once.
 * Nothing goes through the relay: the server sends its own copy.
 */
export function trackPurchase(
  orderId: string,
  serverEventId: string,
  totalValue: number,
  itemsValue: number,
  shipping: number,
  items: { id: string; quantity: number; name?: string; price?: number; category?: string; variant?: string }[],
  coupon?: string,
  userData?: { name?: string; phone?: string; email?: string; district?: string },
) {
  const config = getTrackingConfig();
  const numItems = items.reduce((s, i) => s + i.quantity, 0);
  logEvent('Purchase', { orderId, totalValue, items: items.length });

  const ga4Items: GA4Item[] = items.map((i) => ({
    item_id: i.id,
    item_name: i.name || i.id,
    item_category: i.category || '',
    ...(i.variant ? { item_variant: i.variant } : {}),
    price: i.price || 0,
    quantity: i.quantity,
  }));

  withEventId(serverEventId, () => dlPurchase(orderId, ga4Items, itemsValue, shipping, coupon, userData));

  if (config.fbPixelEnabled && config.fbPixelId) {
    fbq('track', 'Purchase', {
      content_ids: items.map((i) => i.id),
      content_type: 'product_group',
      contents: items.map((i) => ({ id: i.id, quantity: i.quantity })),
      value: totalValue,
      currency: 'BDT',
      num_items: numItems,
    }, getFbTrackOpts(serverEventId));
  }

  if (config.ga4Enabled && config.ga4Id) {
    gtag('event', 'purchase', {
      transaction_id: orderId,
      value: itemsValue,
      currency: 'BDT',
      shipping,
      coupon: coupon || undefined,
      items: ga4Items,
    });
  }

  if (config.tiktokPixelEnabled && config.tiktokPixelId) {
    // 'Purchase', not 'CompletePayment': the server copy uses this name, and
    // TikTok only deduplicates copies with the same name and event id.
    ttq('Purchase', {
      content_type: 'product',
      contents: ttContents(ga4Items),
      value: totalValue,
      currency: 'BDT',
    }, { event_id: serverEventId });
  }
}

/**
 * The customer placed an order that is not a purchase yet (an online payment
 * still to be verified, or an order held for review). The server sends the
 * Purchase once the payment is verified (purchaseOnOrderConfirmed).
 *
 * Only a dataLayer note is left here; no GTM tag listens for `order_placed`.
 */
export function trackOrderPlaced(
  orderId: string,
  totalValue: number,
  items: { id: string; quantity: number; name?: string; price?: number; category?: string; variant?: string }[],
) {
  logEvent('OrderPlaced', { orderId, totalValue, items: items.length });
  pushDataLayerEvent('order_placed', { order_id: orderId, value: totalValue, currency: 'BDT', num_items: items.reduce((s, i) => s + i.quantity, 0) });
}
