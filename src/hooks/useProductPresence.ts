import { useEffect, useRef, useState } from 'react';

/**
 * How many OTHER people have this product page open right now.
 *
 * Real concurrency, from the server: this tab heartbeats, and the answer counts
 * the distinct other sessions that have beaten inside the window. There is no
 * random number and no multiplier anywhere in this file — if nobody else is
 * looking, the honest answer is 0 and the badge is not shown.
 */

const HEARTBEAT_MS = 30_000; // half the server's 60s presence window
const SESSION_KEY = 'imegamart_presence_session';

/** A random id for this tab. Never identifies a person; the server stores only a salted hash. */
function sessionId(): string {
  try {
    const existing = sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    sessionStorage.setItem(SESSION_KEY, id);
    return id;
  } catch {
    return '';
  }
}

/** Live viewers (excluding this tab) and distinct visitors today — both real. */
export function useProductPresence(productId: string | undefined): { others: number; today: number } {
  const [others, setOthers] = useState(0);
  const [today, setToday] = useState(0);
  // Kept in a ref so the polling effect never restarts on a count change.
  const cancelled = useRef(false);
  // Only the latest heartbeat may update the counts: a slow earlier response
  // must not overwrite a newer one.
  const seq = useRef(0);

  useEffect(() => {
    if (!productId) return;
    const id = sessionId();
    if (!id) return; // no sessionStorage (private mode) — skip silently

    cancelled.current = false;

    const beat = async () => {
      const mine = ++seq.current;
      try {
        const res = await fetch('/api/product-presence.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ productId: Number(productId), sessionId: id }),
        });
        if (!res.ok) return;
        const json = await res.json() as { others?: number; today?: number };
        if (!cancelled.current && mine === seq.current) {
          setOthers(Math.max(0, Number(json.others) || 0));
          setToday(Math.max(0, Number(json.today) || 0));
        }
      } catch {
        // Offline or endpoint missing: leave the badge hidden rather than
        // showing a stale or invented number.
        if (!cancelled.current) setOthers(0);
      }
    };

    void beat();
    const timer = window.setInterval(beat, HEARTBEAT_MS);

    // Pause while the tab is hidden: a backgrounded tab is not a viewer, and
    // counting it would inflate every product.
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void beat();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled.current = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [productId]);

  return { others, today };
}
