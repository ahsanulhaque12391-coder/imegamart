/**
 * Automatic checkout-draft capture (browser side). No customer checkbox: once
 * the checkout shows a name, a valid mobile number and at least one product, a
 * minimal draft is saved in the background so staff can follow up an
 * unfinished checkout.
 *
 * Sends only the name, the normalized phone and product / option / quantity —
 * never the address, email, payment details, the honeypot or any hidden field.
 * Saves are debounced and triggered by field blur and cart changes, never per
 * keystroke. A newer save aborts an older in-flight one, and the server ignores
 * anything older than what it already has (clientSeq), so a slow response can
 * never win. When the details become invalid or empty, the server is told to
 * forget them, so an alert can never go out with stale details.
 *
 * Capture failure is silent by design: it must never affect checkout.
 */
import { normalizeBdPhone, BD_MOBILE_RE } from './phone';

/** localStorage, so every tab of this browser session shares one draft. */
const ATTEMPT_KEY = 'imegamart_checkout_attempt';
const REF_RE = /^CA[0-9a-f]{24}$/;

export interface LeadItem { productId: string; variant?: string; quantity: number }
export interface LeadSnapshot { name: string; phone: string; items: LeadItem[]; source: 'cart' | 'buy_now' }
export interface DraftResponse { saved: boolean; attemptRef?: string | null }
export type DraftTransport = (body: Record<string, unknown>, signal: AbortSignal) => Promise<DraftResponse | null>;

function store(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

export function readAttemptRef(): string {
  try {
    const ref = store()?.getItem(ATTEMPT_KEY) ?? '';
    return REF_RE.test(ref) ? ref : '';
  } catch {
    return '';
  }
}

function writeAttemptRef(ref: string): void {
  try { store()?.setItem(ATTEMPT_KEY, ref); } catch { /* ignore */ }
}

export function clearAttemptRef(): void {
  try { store()?.removeItem(ATTEMPT_KEY); } catch { /* ignore */ }
}

/** Name, a valid mobile number and at least one product. */
export function isEligibleSnapshot(s: LeadSnapshot): boolean {
  return s.name.trim().length >= 2 && BD_MOBILE_RE.test(normalizeBdPhone(s.phone)) && s.items.length > 0;
}

function snapshotKey(s: LeadSnapshot): string {
  const items = s.items
    .map((i) => [String(i.productId), i.variant ?? '', i.quantity] as const)
    .map((tuple) => JSON.stringify(tuple))
    .sort();
  return JSON.stringify([s.name.trim(), normalizeBdPhone(s.phone), items, s.source]);
}

const CLEARED_KEY = '__cleared__';

export interface DraftSaverOptions {
  transport: DraftTransport;
  debounceMs?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export function createDraftSaver(opts: DraftSaverOptions) {
  const debounceMs = opts.debounceMs ?? 800;
  const now = opts.now ?? (() => Date.now());
  const setTimer = opts.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let timer: unknown = null;
  let inflight: AbortController | null = null;
  let lastSentKey = '';
  let lastSeq = 0;
  let disposed = false;

  const nextSeq = () => { lastSeq = Math.max(lastSeq + 1, now()); return lastSeq; };
  const stopTimer = () => { if (timer !== null) { clearTimer(timer); timer = null; } };

  const post = async (body: Record<string, unknown>, key: string) => {
    inflight?.abort();
    const controller = new AbortController();
    inflight = controller;
    try {
      const res = await opts.transport(body, controller.signal);
      if (controller.signal.aborted || disposed) return;
      if (body.action === 'clear_contact') {
        lastSentKey = key;
      } else if (res?.saved && typeof res.attemptRef === 'string' && REF_RE.test(res.attemptRef)) {
        writeAttemptRef(res.attemptRef);
        lastSentKey = key;
      }
    } catch { /* never affects checkout */ } finally {
      if (inflight === controller) inflight = null;
    }
  };

  const saver = {
    /** Schedule a save of the current snapshot (debounced). */
    request(s: LeadSnapshot): void {
      if (disposed) return;
      stopTimer();
      if (s.items.length === 0) {
        if (readAttemptRef()) saver.discard('cart_cleared');
        return;
      }
      if (!isEligibleSnapshot(s)) {
        // The customer replaced valid details with invalid/empty ones: the
        // server forgets the old name and number (no personal data is sent).
        if (!readAttemptRef() || lastSentKey === CLEARED_KEY) return;
        timer = setTimer(() => {
          timer = null;
          void post({ action: 'clear_contact', mode: 'automatic', clientSeq: nextSeq() }, CLEARED_KEY);
        }, debounceMs);
        return;
      }
      const key = snapshotKey(s);
      if (key === lastSentKey) return;
      timer = setTimer(() => {
        timer = null;
        void post({
          action: 'save',
          attemptRef: readAttemptRef() || undefined,
          name: s.name.trim(),
          phone: normalizeBdPhone(s.phone),
          items: s.items.map((i) => ({ productId: i.productId, variant: i.variant ?? '', quantity: i.quantity })),
          source: s.source,
          mode: 'automatic',
          clientSeq: nextSeq(),
        }, key);
      }, debounceMs);
    },
    /** Cart cleared / customer discarded: the server deletes the draft and suppresses its alert. */
    discard(reason: 'cart_cleared' | 'customer_discarded'): void {
      stopTimer();
      inflight?.abort();
      inflight = null;
      const hadRef = readAttemptRef() !== '';
      clearAttemptRef();
      lastSentKey = '';
      if (!hadRef || disposed) return;
      void opts.transport({ action: 'discard', reason, clientSeq: nextSeq() }, new AbortController().signal).catch(() => undefined);
    },
    /** The order was accepted: this attempt is finished and must not be discarded. */
    finish(): void {
      stopTimer();
      inflight?.abort();
      inflight = null;
      clearAttemptRef();
      lastSentKey = '';
    },
    dispose(): void {
      disposed = true;
      stopTimer();
      inflight?.abort();
    },
    pending(): boolean {
      return timer !== null || inflight !== null;
    },
  };
  return saver;
}

export type DraftSaver = ReturnType<typeof createDraftSaver>;

export const fetchDraftTransport: DraftTransport = async (body, signal) => {
  const res = await fetch('/api/checkout-draft.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
    credentials: 'same-origin',
  });
  if (!res.ok) return null;
  return (await res.json()) as DraftResponse;
};
