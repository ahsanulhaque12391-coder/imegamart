/**
 * Public origin of the shop for canonical, Open Graph and structured-data URLs.
 * Fixed at build time: a release for another domain builds with
 * VITE_SITE_URL=https://example.com (vite.config.ts applies the same value to
 * index.html). No trailing slash.
 */
export const SITE_ORIGIN: string = String(import.meta.env.VITE_SITE_URL || 'https://imegamartbd.com').replace(/\/+$/, '');
