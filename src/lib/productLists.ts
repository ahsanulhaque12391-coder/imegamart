import { useSyncExternalStore } from 'react';

/**
 * Product-id lists kept in this browser: wishlist, compare, recently viewed.
 * shortcut: localStorage only, so a list does not follow the customer to another
 * device; move it behind the customer API if accounts need that.
 */
export type ProductListName = 'wishlist' | 'compare' | 'recent';

export const LIST_LIMIT: Record<ProductListName, number> = { wishlist: 100, compare: 4, recent: 12 };

const storageKey = (name: ProductListName) => `imegamart_${name}`;
const listeners = new Set<() => void>();
// useSyncExternalStore needs the same array back until the list actually changes.
const cache = new Map<ProductListName, string[]>();

export function readList(name: ProductListName): string[] {
  let ids = cache.get(name);
  if (!ids) {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(storageKey(name)) || '[]');
      ids = Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string').slice(0, LIST_LIMIT[name]) : [];
    } catch {
      ids = [];
    }
    cache.set(name, ids);
  }
  return ids;
}

function writeList(name: ProductListName, ids: string[]): void {
  cache.set(name, ids);
  try { localStorage.setItem(storageKey(name), JSON.stringify(ids)); } catch { /* storage unavailable: the list lasts for this page */ }
  listeners.forEach((l) => l());
}

/** Add or remove one product. 'full' means the list is at its limit and nothing changed. */
export function toggleListed(name: ProductListName, id: string): 'added' | 'removed' | 'full' {
  const ids = readList(name);
  if (ids.includes(id)) {
    writeList(name, ids.filter((x) => x !== id));
    return 'removed';
  }
  if (ids.length >= LIST_LIMIT[name]) return 'full';
  writeList(name, [...ids, id]);
  return 'added';
}

/** Newest first, no duplicates, oldest dropped past the limit. */
export function pushRecent(id: string): void {
  const ids = readList('recent');
  if (ids[0] === id) return;
  writeList('recent', [id, ...ids.filter((x) => x !== id)].slice(0, LIST_LIMIT.recent));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useProductList(name: ProductListName): string[] {
  return useSyncExternalStore(subscribe, () => readList(name));
}
