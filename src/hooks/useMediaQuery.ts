import { useSyncExternalStore } from 'react';

/** Follows a CSS media query, for the few places where a layout needs other elements and not just other styles. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query);
      list.addEventListener?.('change', notify);
      return () => list.removeEventListener?.('change', notify);
    },
    () => window.matchMedia(query).matches,
  );
}
