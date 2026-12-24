/** The page of a category; the server writes the same address (categoryPath in public/api/utils/page_head.php). */
export function categoryPath(slug: string): string {
  return `/collections/${encodeURIComponent(slug)}`;
}

export const OFFERS_PATH = '/offers';

/** The shop, a category or the offers: the pages that list products. In any letter case, as on the server. */
export const isListPage = (pathname: string) => /^\/(?:shop|offers|collections\/[^/]+)\/?$/i.test(pathname);

/**
 * A shop link as it was saved (menu button, banner), with the page's present address.
 *
 * Until December 2026 a category was /shop?cat=SLUG and the offers /shop?offer=1. The
 * server redirects those, but a tap inside the app never reaches it. Whatever else the
 * link carries (a sort order, utm_…) stays.
 */
export function storeLink(link: string): string {
  const [path, query] = link.split('?', 2);
  if (path !== '/shop' || !query) return link;
  const rest = new URLSearchParams(query);
  const cat = rest.get('cat');
  const target = cat ? categoryPath(cat) : rest.get('offer') === '1' ? OFFERS_PATH : '';
  if (!target) return link;
  rest.delete('cat');
  if (!cat) rest.delete('offer');
  const tail = rest.toString();
  return tail ? `${target}?${tail}` : target;
}
