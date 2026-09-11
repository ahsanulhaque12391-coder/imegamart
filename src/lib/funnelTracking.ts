/**
 * Granular funnel tracking events for conversion optimization.
 * Integrates with existing FB Pixel, GA4/GTM, TikTok, and server-side CAPI.
 */
import { getTrackingConfig } from '@/lib/trackingConfig';
import { generateEventId } from '@/lib/eventId';
import { sendServerSideEvent } from '@/lib/serverTracking';

function fbq(...args: unknown[]) {
  if (typeof window !== 'undefined' && typeof window.fbq === 'function') {
    window.fbq(...args);
  }
}

function gtag(...args: unknown[]) {
  if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
    window.gtag(...args);
  }
}

function pushDataLayer(event: string, data?: Record<string, unknown>) {
  if (typeof window !== 'undefined') {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event, ...data });
  }
}

function logFunnel(name: string, data?: unknown) {
  if (import.meta.env.DEV) {
    console.log(`%c[Funnel] ${name}`, 'color:#f59e0b;font-weight:bold', data);
  }
}

/** Fired when user clicks the checkout button */
export function trackBeginCheckoutClick(source: 'cart_page' | 'buy_now' | 'sticky_bar', value: number, itemCount: number) {
  const config = getTrackingConfig();
  const eventId = generateEventId();
  logFunnel('begin_checkout_click', { source, value, itemCount });

  pushDataLayer('begin_checkout_click', { source, value, currency: 'BDT', item_count: itemCount });

  if (config.fbPixelEnabled && config.fbPixelId) {
    fbq('trackCustom', 'BeginCheckoutClick', { source, value, currency: 'BDT', num_items: itemCount }, { eventID: eventId });
  }

  if (config.ga4Enabled && config.ga4Id) {
    gtag('event', 'begin_checkout_click', { source, value, currency: 'BDT', items_count: itemCount });
  }

  sendServerSideEvent('BeginCheckoutClick', eventId, undefined, { value, currency: 'BDT', num_items: itemCount });
}

/** Fired when user focuses the first form field */
export function trackFormStarted(formType: 'checkout' | 'buy_now') {
  const eventId = generateEventId();
  logFunnel('form_started', { formType });

  pushDataLayer('form_started', { form_type: formType });

  const config = getTrackingConfig();
  if (config.ga4Enabled && config.ga4Id) {
    gtag('event', 'form_started', { form_type: formType });
  }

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
  if (config.ga4Enabled && config.ga4Id) {
    gtag('event', 'form_completed', { form_type: formType, value, currency: 'BDT' });
  }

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
  if (config.ga4Enabled && config.ga4Id) {
    gtag('event', 'checkout_error', { error_type: errorType, error_message: errorMessage, value });
  }

  if (config.fbPixelEnabled && config.fbPixelId) {
    fbq('trackCustom', 'CheckoutError', { error_type: errorType, value, currency: 'BDT' }, { eventID: eventId });
  }
}
