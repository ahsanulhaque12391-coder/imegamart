import { useCallback, useEffect, useRef } from 'react';
import {
  createDraftSaver, fetchDraftTransport, readAttemptRef,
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
 */
export function useCheckoutLeadCapture({ source, name, phone, items, active }: Params) {
  const saverRef = useRef<DraftSaver | null>(null);
  const snapshotRef = useRef<LeadSnapshot>({ source, name, phone, items });
  snapshotRef.current = { source, name, phone, items };

  const saver = useCallback((): DraftSaver => {
    if (!saverRef.current) saverRef.current = createDraftSaver({ transport: fetchDraftTransport });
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

  /** Sent with the order so the backend can link this session's draft. */
  const attemptRef = useCallback(() => readAttemptRef(), []);
  /** Call when the order is accepted, BEFORE clearing the cart. */
  const finish = useCallback(() => saver().finish(), [saver]);

  return { onFieldBlur, attemptRef, finish };
}
