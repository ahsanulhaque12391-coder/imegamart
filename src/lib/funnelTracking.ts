/**
 * Granular funnel tracking events for conversion optimization.
 * Integrates with existing FB Pixel, GA4/GTM, TikTok, and server-side CAPI.
 */
import { getTrackingConfig } from '@/lib/trackingConfig';
import { generateEventId } from '@/lib/eventId';

function fbq(...args: unknown[]) {
  if (typeof window !== 'undefined' && typeof window.fbq === 'function') {
    window.fbq(...args);
  }
}

function pushDataLayer(event: string, data?: Record<string, unknown>) {
  if (typeof window !== 'undefined') {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event, page_title: document.title, page_path: window.location.pathname + window.location.search, ...data });
  }
}

function logFunnel(name: string, data?: unknown) {
  if (import.meta.env.DEV) {
    console.log(`%c[Funnel] ${name}`, 'color:#f59e0b;font-weight:bold', data);
  }
}

/** Fired when user clicks the checkout button. Param is click_source, never
 * `source`: GA4 treats `source` as session source (cart_page pollution). */
let lastBeginCheckoutClick = { key: '', at: 0 };
export function trackBeginCheckoutClick(source: 'cart_page' | 'buy_now' | 'sticky_bar', value: number, itemCount: number) {
  // Once per checkout entry: a double-tap / re-render must not count twice.
  const key = `${source}|${value}|${itemCount}`;
  const now = Date.now();
  if (lastBeginCheckoutClick.key === key && now - lastBeginCheckoutClick.at < 3000) return;
  lastBeginCheckoutClick = { key, at: now };
  const config = getTrackingConfig();
  const eventId = generateEventId();
  logFunnel('begin_checkout_click', { source, value, itemCount });

  pushDataLayer('begin_checkout_click', { click_source: source, value, currency: 'BDT', item_count: itemCount });

  if (config.fbPixelEnabled && config.fbPixelId) {
    fbq('trackCustom', 'BeginCheckoutClick', { click_source: source, value, currency: 'BDT', num_items: itemCount }, { eventID: eventId });
  }

  // No direct gtag copy: GTM GA4 tag sends the dataLayer push above;
  // a second gtag() call double-counted this event (audit 2026-12-22).
  // No server copy: the CAPI relay accepts standard events only and answers this one 400.
}

/** Fired when user focuses the first form field */
export function trackFormStarted(formType: 'checkout' | 'buy_now') {
  const eventId = generateEventId();
  logFunnel('form_started', { formType });

  pushDataLayer('form_started', { form_type: formType });

  const config = getTrackingConfig();
  // No direct gtag copy: GTM GA4 tag sends the dataLayer push above;
  // a second gtag() call double-counted this event (audit 2026-12-22).

  if (config.fbPixelEnabled && config.fbPixelId) {
    fbq('trackCustom', 'FormStarted', { form_type: formType }, { eventID: eventId });
  }
}

/** Fired when all form fields pass Zod validation */
export function trackFormCompleted(formType: 'checkout' | 'buy_now', value: number) {
  const eventId = generateEventId();
  logFunnel('form_completed', { formType, value });

  pushDataLayer('form_completed', { form_type: formType, value, currency: 'BDT' });

  const config = getTrackingConfig();
  // No direct gtag copy: GTM GA4 tag sends the dataLayer push above;
  // a second gtag() call double-counted this event (audit 2026-12-22).

  if (config.fbPixelEnabled && config.fbPixelId) {
    fbq('trackCustom', 'FormCompleted', { form_type: formType, value, currency: 'BDT' }, { eventID: eventId });
  }
}

/** Fired on validation failure or API error during checkout */
export function trackCheckoutError(errorType: 'validation' | 'api' | 'payment' | 'fraud_blocked', errorMessage: string, value?: number) {
  const eventId = generateEventId();
  logFunnel('checkout_error', { errorType, errorMessage, value });

  pushDataLayer('checkout_error', { error_type: errorType, error_message: errorMessage, value, currency: 'BDT' });

  const config = getTrackingConfig();
  // No direct gtag copy: GTM GA4 tag sends the dataLayer push above;
  // a second gtag() call double-counted this event (audit 2026-12-22).

  if (config.fbPixelEnabled && config.fbPixelId) {
    fbq('trackCustom', 'CheckoutError', { error_type: errorType, value, currency: 'BDT' }, { eventID: eventId });
  }
}
