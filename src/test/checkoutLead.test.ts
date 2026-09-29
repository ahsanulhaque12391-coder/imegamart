import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDraftSaver, isEligibleSnapshot, readAttemptRef, clearAttemptRef,
  type DraftResponse, type LeadSnapshot,
} from '@/lib/checkoutLead';

const REF_A = 'CA' + 'a'.repeat(24);
const REF_B = 'CA' + 'b'.repeat(24);

function snap(over: Partial<LeadSnapshot> = {}): LeadSnapshot {
  return { name: 'রহিম', phone: '01712345678', items: [{ productId: '7', variant: '', quantity: 1 }], source: 'cart', ...over };
}

/** Manual timers so debounce is tested without waiting. */
function manualTimers() {
  const pending = new Map<number, () => void>();
  let id = 0;
  return {
    setTimer: (fn: () => void) => { id += 1; pending.set(id, fn); return id; },
    clearTimer: (h: unknown) => { pending.delete(h as number); },
    flush: () => { const fns = [...pending.values()]; pending.clear(); fns.forEach((f) => f()); },
    size: () => pending.size,
  };
}

describe('checkout lead eligibility', () => {
  it('needs a name, a valid mobile number and a product', () => {
    expect(isEligibleSnapshot(snap())).toBe(true);
    expect(isEligibleSnapshot(snap({ name: ' ' }))).toBe(false);
    expect(isEligibleSnapshot(snap({ phone: '0171234' }))).toBe(false);
    expect(isEligibleSnapshot(snap({ phone: '+880 1712-345678' }))).toBe(true);
    expect(isEligibleSnapshot(snap({ items: [] }))).toBe(false);
  });
});

describe('draft saver (automatic capture, no checkbox)', () => {
  beforeEach(() => { localStorage.clear(); });

  it('captures an eligible draft automatically and records the mode, never consent', async () => {
    const transport = vi.fn(async (_body: Record<string, unknown>): Promise<DraftResponse> => ({ saved: true, attemptRef: REF_A }));
    const t = manualTimers();
    const saver = createDraftSaver({ transport, setTimer: t.setTimer, clearTimer: t.clearTimer });
    saver.request(snap());
    t.flush();
    await vi.waitFor(() => expect(readAttemptRef()).toBe(REF_A));
    const body = transport.mock.calls[0][0] as Record<string, unknown>;
    expect(body).toMatchObject({ action: 'save', mode: 'automatic' });
    expect(body).not.toHaveProperty('consent');
  });

  it('debounces bursts into one save and sends only the minimum fields', async () => {
    const transport = vi.fn(async (_body: Record<string, unknown>): Promise<DraftResponse> => ({ saved: true, attemptRef: REF_A }));
    const t = manualTimers();
    const saver = createDraftSaver({ transport, setTimer: t.setTimer, clearTimer: t.clearTimer });
    for (const name of ['র', 'রহ', 'রহি', 'রহিম']) saver.request(snap({ name }));
    expect(t.size()).toBe(1);
    t.flush();
    await vi.waitFor(() => expect(readAttemptRef()).toBe(REF_A));
    expect(transport).toHaveBeenCalledTimes(1);
    const body = transport.mock.calls[0][0] as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['action', 'attemptRef', 'clientSeq', 'items', 'mode', 'name', 'phone', 'source']);
    expect(body).not.toHaveProperty('address');
    expect(body).not.toHaveProperty('email');
    expect(body.phone).toBe('01712345678');
  });

  it('sends nothing for partial details when no draft exists yet', () => {
    const transport = vi.fn();
    const t = manualTimers();
    const saver = createDraftSaver({ transport, setTimer: t.setTimer, clearTimer: t.clearTimer });
    saver.request(snap({ phone: '0171' }));
    saver.request(snap({ name: '' }));
    t.flush();
    expect(transport).not.toHaveBeenCalled();
  });

  it('does not resend an unchanged draft', async () => {
    const transport = vi.fn(async (): Promise<DraftResponse> => ({ saved: true, attemptRef: REF_A }));
    const t = manualTimers();
    const saver = createDraftSaver({ transport, setTimer: t.setTimer, clearTimer: t.clearTimer });
    saver.request(snap()); t.flush();
    await vi.waitFor(() => expect(readAttemptRef()).toBe(REF_A));
    saver.request(snap()); t.flush();
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('tells the server to forget details replaced by invalid ones, without sending them', async () => {
    const transport = vi.fn(async (body: Record<string, unknown>): Promise<DraftResponse> => (
      body.action === 'save' ? { saved: true, attemptRef: REF_A } : { saved: false }
    ));
    const t = manualTimers();
    const saver = createDraftSaver({ transport, setTimer: t.setTimer, clearTimer: t.clearTimer });
    saver.request(snap()); t.flush();
    await vi.waitFor(() => expect(readAttemptRef()).toBe(REF_A));
    saver.request(snap({ phone: '0171' })); t.flush();
    await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(2));
    const cleared = transport.mock.calls[1][0] as Record<string, unknown>;
    expect(cleared).toMatchObject({ action: 'clear_contact' });
    expect(cleared).not.toHaveProperty('phone');
    expect(cleared).not.toHaveProperty('name');
    expect(readAttemptRef()).toBe(REF_A); // the draft stays open

    saver.request(snap({ phone: '01' })); t.flush();
    await Promise.resolve();
    expect(transport).toHaveBeenCalledTimes(2); // still invalid: not repeated

    saver.request(snap()); t.flush();
    await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(3));
    expect(transport.mock.calls[2][0]).toMatchObject({ action: 'save', phone: '01712345678' });
  });

  it('aborts a stale in-flight save and never adopts its response', async () => {
    let resolveFirst: (v: DraftResponse) => void = () => undefined;
    const signals: AbortSignal[] = [];
    const transport = vi.fn((_body: Record<string, unknown>, signal: AbortSignal) => {
      signals.push(signal);
      if (signals.length === 1) return new Promise<DraftResponse>((r) => { resolveFirst = r; });
      return Promise.resolve({ saved: true, attemptRef: REF_B });
    });
    const t = manualTimers();
    const saver = createDraftSaver({ transport, setTimer: t.setTimer, clearTimer: t.clearTimer, now: () => 1000 });
    saver.request(snap({ name: 'প্রথম' })); t.flush();
    saver.request(snap({ name: 'দ্বিতীয়' })); t.flush();
    expect(signals[0].aborted).toBe(true);
    await vi.waitFor(() => expect(readAttemptRef()).toBe(REF_B));
    resolveFirst({ saved: true, attemptRef: REF_A });
    await Promise.resolve();
    expect(readAttemptRef()).toBe(REF_B);
    const seqs = transport.mock.calls.map((c) => (c[0] as { clientSeq: number }).clientSeq);
    expect(seqs[1]).toBeGreaterThan(seqs[0]);
  });

  it('discards the draft when the cart is cleared, and forgets it after an order', async () => {
    const transport = vi.fn(async (body: Record<string, unknown>): Promise<DraftResponse> => (
      body.action === 'save' ? { saved: true, attemptRef: REF_A } : { saved: false }
    ));
    const t = manualTimers();
    const saver = createDraftSaver({ transport, setTimer: t.setTimer, clearTimer: t.clearTimer });
    saver.request(snap()); t.flush();
    await vi.waitFor(() => expect(readAttemptRef()).toBe(REF_A));
    saver.request(snap({ items: [] }));
    expect(transport.mock.calls.at(-1)?.[0]).toMatchObject({ action: 'discard', reason: 'cart_cleared' });
    expect(readAttemptRef()).toBe('');

    const calls = transport.mock.calls.length;
    saver.request(snap()); t.flush();
    await vi.waitFor(() => expect(readAttemptRef()).toBe(REF_A));
    saver.finish();
    expect(readAttemptRef()).toBe('');
    expect(transport.mock.calls.length).toBe(calls + 1); // finish() sends nothing
  });

  it('shares one draft reference across tabs of the same browser', async () => {
    const transport = vi.fn(async (_body: Record<string, unknown>): Promise<DraftResponse> => ({ saved: true, attemptRef: REF_A }));
    const t = manualTimers();
    const tab1 = createDraftSaver({ transport, setTimer: t.setTimer, clearTimer: t.clearTimer });
    tab1.request(snap()); t.flush();
    await vi.waitFor(() => expect(readAttemptRef()).toBe(REF_A));
    const tab2 = createDraftSaver({ transport, setTimer: t.setTimer, clearTimer: t.clearTimer });
    tab2.request(snap({ items: [{ productId: '7', quantity: 2 }] })); t.flush();
    await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(2));
    expect((transport.mock.calls[1][0] as { attemptRef: string }).attemptRef).toBe(REF_A);
    clearAttemptRef();
  });
});
