import { useEffect, useRef, type RefObject } from 'react';

/**
 * Gentle auto-advance for horizontally scrolling homepage rows
 * (Ghorer Bazar style): every few seconds the row slides one item,
 * loops back to the start at the end, and pauses while the shopper
 * hovers, focuses, touches or wheels it — resuming after a short idle.
 * Only runs while the row is on screen, the tab is visible, the row
 * actually overflows, and the user has not asked for reduced motion.
 */
export function useAutoAdvanceRow(
  ref: RefObject<HTMLElement | null>,
  intervalMs = 4200,
) {
  const pausedUntil = useRef(0);
  const hovering = useRef(false);
  const visible = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const io = 'IntersectionObserver' in window
      ? new IntersectionObserver((entries) => {
          visible.current = entries.some((e) => e.isIntersecting);
        }, { threshold: 0.35 })
      : null;
    if (io) io.observe(el); else visible.current = true;

    const id = window.setInterval(() => {
      if (!visible.current || hovering.current) return;
      if (document.visibilityState !== 'visible') return;
      if (Date.now() < pausedUntil.current) return;
      if (el.scrollWidth <= el.clientWidth + 8) return; // fits: nothing to rotate
      const first = el.firstElementChild as HTMLElement | null;
      const gap = parseFloat(getComputedStyle(el).columnGap || '0') || 0;
      const step = first ? first.offsetWidth + gap : el.clientWidth * 0.5;
      const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 8;
      if (atEnd) el.scrollTo({ left: 0, behavior: 'smooth' });
      else el.scrollBy({ left: step, behavior: 'smooth' });
    }, intervalMs);

    return () => { window.clearInterval(id); io?.disconnect(); };
  }, [ref, intervalMs]);

  const pauseBriefly = () => { pausedUntil.current = Date.now() + 6000; };
  return {
    onMouseEnter: () => { hovering.current = true; },
    onMouseLeave: () => { hovering.current = false; pauseBriefly(); },
    onFocusCapture: () => { hovering.current = true; },
    onBlurCapture: () => { hovering.current = false; pauseBriefly(); },
    onTouchStart: pauseBriefly,
    onTouchEnd: pauseBriefly,
    onWheel: pauseBriefly,
    onPointerDown: pauseBriefly,
  };
}
