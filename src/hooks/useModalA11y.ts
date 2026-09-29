import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])', 'textarea:not([disabled])', '[tabindex]:not([tabindex="-1"])',
].join(',');

function focusables(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  );
}

let lockCount = 0;
let savedScrollY = 0;

function lockScroll() {
  if (lockCount++ > 0) return;
  savedScrollY = window.scrollY;
  // Hiding the page scrollbar would widen the page and shift everything
  // sideways (the "shake" on open/close); keep its width reserved instead.
  const scrollbar = window.innerWidth - document.documentElement.clientWidth;
  if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`;
  document.body.classList.add('modal-open');
  document.body.style.top = `-${savedScrollY}px`;
}

function unlockScroll() {
  if (--lockCount > 0) return;
  lockCount = 0;
  document.body.classList.remove('modal-open');
  document.body.style.top = '';
  document.body.style.paddingRight = '';
  // The site uses `scroll-behavior: smooth`, which turned this restore into a
  // visible scroll from the top back down on every modal close (and left the
  // page moving under the next tap). Restore instantly instead.
  const root = document.documentElement;
  const previousBehavior = root.style.scrollBehavior;
  root.style.scrollBehavior = 'auto';
  window.scrollTo(0, savedScrollY);
  root.style.scrollBehavior = previousBehavior;
}

/**
 * Dialog behaviour for custom overlays: moves focus inside on open, traps Tab,
 * closes on Escape, locks background scroll, and returns focus to the element
 * that opened it.
 */
export function useModalA11y(
  open: boolean,
  containerRef: RefObject<HTMLElement>,
  onClose: () => void,
  options: { initialFocusRef?: RefObject<HTMLElement>; lockBodyScroll?: boolean } = {},
) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const { initialFocusRef, lockBodyScroll = true } = options;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    if (lockBodyScroll) lockScroll();

    const raf = requestAnimationFrame(() => {
      const container = containerRef.current;
      if (!container) return;
      const target = initialFocusRef?.current ?? focusables(container)[0] ?? container;
      target.focus({ preventScroll: true });
    });

    const onKey = (e: KeyboardEvent) => {
      const container = containerRef.current;
      if (!container) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusables(container);
      if (items.length === 0) { e.preventDefault(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !container.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKey, true);
      if (lockBodyScroll) unlockScroll();
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [open, containerRef, initialFocusRef, lockBodyScroll]);
}
