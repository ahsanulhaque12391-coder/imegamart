export {};

declare global {
  interface Window {
    /** Meta (Facebook) Pixel — injected by the pixel snippet. */
    fbq?: (...args: unknown[]) => void;
    /** Google Analytics / gtag.js. */
    gtag?: (...args: unknown[]) => void;
    /** TikTok Pixel. */
    ttq?: {
      track: (event: string, params?: Record<string, unknown>, opts?: Record<string, unknown>) => void;
      [key: string]: unknown;
    };
    /** Google Tag Manager data layer. */
    dataLayer?: Record<string, unknown>[];
  }
}
