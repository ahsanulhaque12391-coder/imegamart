import { useCallback, useEffect, useRef } from 'react';
import {
  beaconDraftTransport, createDraftSaver, fetchDraftTransport, readAttemptRef,
  type DraftSaver, type LeadItem, type LeadSnapshot,
} from '@/lib/checkoutLead';

interface Params {
  source: LeadSnapshot['source'];
  name: string;
  phone: string;
  items: LeadItem[];
  /** Only while the checkout form is actually on screen. */
  active: boolean;
}

/**
 * Automatic draft capture for the cart checkout and Buy Now (no checkbox).
 * Saves on field blur and on cart changes (debounced) — never on every
 * keystroke — and never blocks or delays the order.
 *
 * A final sendBeacon runs when the page is hidden or unloaded, so details
 * typed just before the tab is closed are not lost to the debounce. It is
 * deduplicated against what was already sent.
 */
export function useCheckoutLeadCapture({ source, name, phone, items, active }: Params) {
  const saverRef = useRef<DraftSaver | null>(null);
  const snapshotRef = useRef<LeadSnapshot>({ source, name, phone, items });
  snapshotRef.current = { source, name, phone, items };

  const saver = useCallback((): DraftSaver => {
    if (!saverRef.current) {
      saverRef.current = createDraftSaver({ transport: fetchDraftTransport, beacon: beaconDraftTransport });
    }
    return saverRef.current;
  }, []);

  useEffect(() => () => {
    saverRef.current?.dispose();
    saverRef.current = null;
  }, []);

  const itemsKey = JSON.stringify(items);
  useEffect(() => {
    if (active) saver().request(snapshotRef.current);
  }, [itemsKey, active, saver]);

  const onFieldBlur = useCallback(() => {
    if (active) saver().request(snapshotRef.current);
  }, [active, saver]);

  // Last-chance capture on the way out.
  //
  // 'pagehide' and a 'hidden' visibilitychange, NOT 'beforeunload': iOS Safari
  // and Chrome for Android frequently never fire beforeunload, which is exactly
  // where most of this shop's customers are. visibilitychange also covers the
  // app-switch case, where the tab is never formally unloaded at all.
  //
  // The saver dedupes, so firing on both events costs nothing.
  useEffect(() => {
    if (!active) return;
    const flush = () => { saver().flush(snapshotRef.current); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active, saver]);

  /** Sent with the order so the backend can link this session's draft. */
  const attemptRef = useCallback(() => readAttemptRef(), []);
  /** Call when the order is accepted, BEFORE clearing the cart. */
  const finish = useCallback(() => saver().finish(), [saver]);

  return { onFieldBlur, attemptRef, finish };
}
