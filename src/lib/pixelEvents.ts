import { getTrackingConfig } from '@/lib/trackingConfig';
import { generateEventId } from '@/lib/eventId';
import { sendServerSideEvent } from '@/lib/serverTracking';
import {
  dlViewItem, dlAddToCart, dlBeginCheckout, dlPurchase,
  dlAddPaymentInfo, dlRemoveFromCart, dlViewCart,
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
    ttq('ViewContent', {
      content_type: 'product_group',
      content_id: listId,
    }, { event_id: eventId });
  }

  sendServerSideEvent('ViewContent', eventId, undefined, {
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
      content_type: 'product',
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
      content_type: 'product',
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
    ttq('ViewContent', {
      content_type: 'product',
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
      content_type: 'product',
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

/** 10. purchase — Enhanced Conversions */
/**
 * Emit the Purchase event for an accepted order.
 *
 * `serverEventId` is the identity the backend minted for this order. It MUST be
 * passed: Meta and TikTok deduplicate a browser event against its server copy
 * by matching event_id, and this used to generate its own UUID while the
 * backend generated another — so one purchase was reported twice. The fallback
 * below exists only so a missing id degrades to the old behaviour instead of
 * dropping the event; it is logged because it means dedup will not work.
 *
 * `itemsValue` is the GA4 purchase value: sum(item price x quantity). Shipping
 * is reported separately and the discount is allocated once, never twice.
 */
export function trackPurchase(
  orderId: string,
  totalValue: number,
  items: { id: string; quantity: number; name?: string; price?: number; category?: string; variant?: string }[],
  shipping = 0,
  coupon?: string,
  userData?: { name?: string; phone?: string; email?: string; district?: string },
  serverEventId?: string,
  itemsValue?: number,
) {
  const config = getTrackingConfig();
  if (!serverEventId) {
    logEvent('Purchase:no-server-event-id', { orderId });
  }
  const eventId = serverEventId || generateEventId();
  // GA4 wants the item subtotal; shipping and tax are their own fields.
  const ga4Value = typeof itemsValue === 'number' ? itemsValue : Math.max(0, totalValue - shipping);
  logEvent('Purchase', { orderId, totalValue, items: items.length });

  const ga4Items: GA4Item[] = items.map(i => ({
    item_id: i.id,
    item_name: i.name || i.id,
    item_category: i.category || '',
    // add_to_cart already reports the variant; without it here the funnel can
    // show which option was added but not which one was actually bought.
    ...(i.variant ? { item_variant: i.variant } : {}),
    price: i.price || 0,
    quantity: i.quantity,
  }));

  // ga4Value, not totalValue: the gtag path below sends the item subtotal with
  // shipping as its own field, so sending the shipping-inclusive total here
  // would make GA4 report two different revenues for one order depending on
  // whether the event arrived via GTM or gtag.
  withEventId(eventId, () => dlPurchase(orderId, ga4Items, ga4Value, shipping, 0, coupon, userData));

  if (config.fbPixelEnabled && config.fbPixelId) {
    fbq('track', 'Purchase', {
      content_ids: items.map(i => i.id),
      content_type: 'product',
      value: totalValue,
      currency: 'BDT',
      contents: items.map(i => ({ id: i.id, quantity: i.quantity })),
      order_id: orderId,
      num_items: items.reduce((s, i) => s + i.quantity, 0),
    }, getFbTrackOpts(eventId));
  }

  if (config.ga4Enabled && config.ga4Id) {
    gtag('event', 'purchase', {
      // A stable transaction_id is GA4's own duplicate guard — it is the order
      // reference, never a fresh id. GA4 does not use Meta/TikTok event_id
      // semantics, so the two mechanisms are kept deliberately separate.
      transaction_id: orderId,
      value: ga4Value,
      currency: 'BDT',
      shipping,
      coupon: coupon || undefined,
      items: ga4Items,
    });
  }

  if (config.tiktokPixelEnabled && config.tiktokPixelId) {
    ttq('CompletePayment', {
      value: totalValue,
      currency: 'BDT',
      quantity: items.reduce((s, i) => s + i.quantity, 0),
      content_id: orderId,
      content_type: 'product',
    }, { event_id: eventId });
  }

  sendServerSideEvent('Purchase', eventId, userData, {
    value: totalValue,
    currency: 'BDT',
    content_ids: items.map(i => i.id),
    contents: items.map(i => ({ id: i.id, quantity: i.quantity, item_price: i.price })),
    order_id: orderId,
    num_items: items.reduce((s, i) => s + i.quantity, 0),
  });
}
