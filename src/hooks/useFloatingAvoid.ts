import { useEffect, useState, type RefObject } from 'react';

/** What a floating button must never cover: product-card action rows and sticky action bars. */
const AVOID_SELECTOR = '.pcard-actions, [data-sticky-bar]';

/**
 * True while the floating element would sit on top of a card's buttons or a
 * sticky bar (FIX-02 §4.7). Checked with elementsFromPoint on scroll/resize,
 * throttled to one frame, so the pill fades out exactly when it is in the way
 * and comes back as soon as it is not.
 */
export function useFloatingAvoid(ref: RefObject<HTMLElement>, enabled = true): boolean {
  const [covering, setCovering] = useState(false);

  useEffect(() => {
    if (!enabled || typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') return;
    let frame = 0;
    const check = () => {
      frame = 0;
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) { setCovering(false); return; }
      // Three sample points across the element's centre line; the element itself is skipped.
      const ys = [r.top + 4, r.top + r.height / 2, r.bottom - 4];
      const xs = [r.left + 4, r.left + r.width / 2, r.right - 4];
      let hit = false;
      outer: for (const y of ys) {
        for (const x of xs) {
          for (const under of document.elementsFromPoint(x, y)) {
            if (el.contains(under)) continue;
            if ((under as Element).closest?.(AVOID_SELECTOR)) { hit = true; break outer; }
            break; // only the topmost element below the pill matters
          }
        }
      }
      setCovering(hit);
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(check); };
    schedule();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [ref, enabled]);

  return covering;
}
