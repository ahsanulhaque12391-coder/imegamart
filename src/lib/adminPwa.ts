import { useEffect } from 'react';
import { getAdminPath } from '@/lib/adminPath';

/**
 * Phone home-screen shortcut for the admin panel ("Add to Home screen").
 *
 * The storefront manifest starts at "/", which would make an admin shortcut
 * open the shop. While any admin screen is mounted we swap in a manifest
 * whose start_url is the admin entry itself, so the installed shortcut
 * opens the panel (login first when signed out). The admin path is only
 * known at runtime, so the manifest is generated as a blob; icons use
 * absolute URLs because blob manifests have no base to resolve against.
 * On the planned admin subdomain the same code keeps working: the entry
 * resolves to the subdomain root.
 */
export function useAdminPwaManifest() {
  useEffect(() => {
    const base = getAdminPath() || window.location.pathname.replace(/\/(login|forgot-password|reset-password)\/?$/, '');
    const origin = window.location.origin;
    const manifest = {
      name: 'I Mega Mart Admin',
      short_name: 'IMM Admin',
      start_url: `${origin}${base || '/'}`,
      scope: `${origin}/`,
      display: 'standalone',
      background_color: '#f8f9fa',
      theme_color: '#D71A28',
      icons: [
        { src: `${origin}/brand/icon-192.png`, sizes: '192x192', type: 'image/png' },
        { src: `${origin}/brand/icon-512.png`, sizes: '512x512', type: 'image/png' },
        { src: `${origin}/brand/icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    };
    const blobUrl = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' }));
    const existing = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const previousHref = existing?.getAttribute('href') ?? null;
    const link = existing ?? document.createElement('link');
    link.rel = 'manifest';
    link.href = blobUrl;
    if (!existing) document.head.appendChild(link);

    const theme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const previousTheme = theme?.getAttribute('content') ?? null;
    if (theme) theme.setAttribute('content', '#D71A28');

    return () => {
      URL.revokeObjectURL(blobUrl);
      if (previousHref) link.href = previousHref;
      else link.remove();
      if (theme && previousTheme) theme.setAttribute('content', previousTheme);
    };
  }, []);
}
