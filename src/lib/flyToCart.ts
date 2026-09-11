/**
 * Premium fly-to-cart animation.
 *
 * Pure DOM, zero React re-renders. Clones a product image (or generates a
 * branded dot) and animates it along a graceful arc into the header cart icon
 * using GPU-accelerated `transform` only. Designed to feel like Apple / top
 * eCommerce: slow start, weighty arc, soft landing.
 *
 * Physics:
 *  - Cubic Bezier path (P0 → control1 → control2 → P3) for organic curve
 *  - Custom easing (ease-out-quint-ish) for "gravity" feel
 *  - Three-stage scale: 1 → 0.85 → 0.6
 *  - Tail fade so the clone melts into the cart instead of vanishing
 *
 * Cart icon is located via `[data-cart-target]`. On arrival we dispatch a
 * `cart:bump` event so the icon can bounce + glow and the count can pop.
 *
 * Respects `prefers-reduced-motion` (skips animation, just bumps cart).
 * Throttled to MAX_CONCURRENT to survive button mashing.
 */

const FLY_CLASS = 'fly-to-cart-clone';
const DURATION = 1050; // ms — premium, not rushed
const MAX_CONCURRENT = 4;
let activeCount = 0;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function bumpCart() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('cart:bump'));
}

interface FlyOptions {
  /** Element the user clicked (button or card). Used to compute origin. */
  origin: HTMLElement | null;
  /** Optional image URL. If absent, a colored dot is used. */
  imageUrl?: string;
  /** Element to clone (e.g. product image). Takes precedence over imageUrl. */
  imageEl?: HTMLImageElement | null;
}

/** Cubic Bezier point on a 1D axis: P0=0, P3=1, with controls c1, c2. */
function cubicBezier1D(t: number, c1: number, c2: number): number {
  const u = 1 - t;
  return 3 * u * u * t * c1 + 3 * u * t * t * c2 + t * t * t;
}

/** Custom easing — slow start, accelerate, gentle deceleration ("gravity"). */
function easeInOutQuart(t: number): number {
  return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
}

export function flyToCart({ origin, imageUrl, imageEl }: FlyOptions): void {
  if (typeof document === 'undefined') return;

  if (prefersReducedMotion() || activeCount >= MAX_CONCURRENT) {
    bumpCart();
    return;
  }

  const target = document.querySelector<HTMLElement>('[data-cart-target]');
  if (!target || !origin) {
    bumpCart();
    return;
  }

  // Resolve a usable image source.
  let src = imageUrl;
  if (!src && imageEl?.currentSrc) src = imageEl.currentSrc;
  if (!src && imageEl?.src) src = imageEl.src;

  // Geometry in viewport coords.
  const originRect = (imageEl ?? origin).getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();

  if (originRect.width === 0 || targetRect.width === 0) {
    bumpCart();
    return;
  }

  const startX = originRect.left + originRect.width / 2;
  const startY = originRect.top + originRect.height / 2;
  const endX = targetRect.left + targetRect.width / 2;
  const endY = targetRect.top + targetRect.height / 2;

  // Build the flying clone.
  const size = Math.max(48, Math.min(80, Math.min(originRect.width, originRect.height) * 0.6));
  const clone = document.createElement('div');
  clone.className = FLY_CLASS;
  clone.setAttribute('aria-hidden', 'true');
  clone.style.cssText = [
    'position:fixed',
    'pointer-events:none',
    'z-index:9999',
    `left:${startX - size / 2}px`,
    `top:${startY - size / 2}px`,
    `width:${size}px`,
    `height:${size}px`,
    'border-radius:9999px',
    'overflow:hidden',
    'background:hsl(var(--primary))',
    // Soft, layered shadow for depth — gets stronger mid-flight via filter.
    'box-shadow:0 18px 40px -10px hsl(0 0% 0% / 0.35), 0 6px 14px -3px hsl(0 0% 0% / 0.22)',
    'will-change:transform,opacity,filter',
    'transform:translate3d(0,0,0) scale(1)',
    'opacity:1',
    'transition:none',
    'backface-visibility:hidden',
  ].join(';');

  if (src) {
    const img = document.createElement('img');
    img.src = src;
    img.alt = '';
    img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block';
    img.decoding = 'async';
    clone.appendChild(img);
  }

  document.body.appendChild(clone);
  activeCount++;

  // Build a cubic Bezier arc from origin → cart.
  // Control points lift the path upward for a graceful parabola, with the
  // second control biased toward the target for a "drop-in" feel.
  const dx = endX - startX;
  const dy = endY - startY;
  const distance = Math.hypot(dx, dy);
  // Lift scales with distance but is clamped so short flights still arc.
  const apexLift = Math.min(260, Math.max(110, distance * 0.45));

  // Control points (relative to start).
  const c1x = dx * 0.25;
  const c1y = -apexLift;            // strong upward lift early
  const c2x = dx * 0.75;
  const c2y = dy * 0.4 - apexLift * 0.35; // ease toward target, still elevated

  const start = performance.now();
  let raf = 0;
  let finished = false;

  const tick = (now: number) => {
    const elapsed = now - start;
    const tRaw = Math.min(1, elapsed / DURATION);
    const t = easeInOutQuart(tRaw);

    // Position along cubic Bezier (controls relative, P0=0, P3=dx/dy).
    const x = cubicBezier1D(t, c1x, c2x) * 1 + (3 * (1 - t) * (1 - t) * t * 0); // simplified
    // Use a clean cubic Bezier evaluation:
    const u = 1 - t;
    const px = 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * dx;
    const py = 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * dy;

    // Three-stage scale: 1 → 0.85 (mid) → 0.6 (end).
    let scale: number;
    if (t < 0.5) {
      // 1 → 0.85
      scale = 1 - (t / 0.5) * 0.15;
    } else {
      // 0.85 → 0.6
      scale = 0.85 - ((t - 0.5) / 0.5) * 0.25;
    }

    // Opacity: stay full until late, then fade to ~0.7, sharp drop at the very end.
    let opacity: number;
    if (tRaw < 0.7) opacity = 1;
    else if (tRaw < 0.92) opacity = 1 - ((tRaw - 0.7) / 0.22) * 0.3; // → 0.7
    else opacity = 0.7 * (1 - (tRaw - 0.92) / 0.08);                 // → 0

    // Subtle rotation gives weight (like a tossed object).
    const rot = (px / Math.max(1, Math.abs(dx))) * 14; // up to ±14deg

    clone.style.transform = `translate3d(${px}px, ${py}px, 0) scale(${scale}) rotate(${rot}deg)`;
    clone.style.opacity = String(opacity);

    if (tRaw < 1) {
      raf = requestAnimationFrame(tick);
    } else if (!finished) {
      finished = true;
      cleanup();
      bumpCart();
    }
    // suppress unused warning from the simplified line above
    void x;
  };

  const cleanup = () => {
    if (raf) cancelAnimationFrame(raf);
    if (clone.parentNode) clone.parentNode.removeChild(clone);
    activeCount = Math.max(0, activeCount - 1);
  };

  raf = requestAnimationFrame(tick);

  // Safety net: never leak the node if tab is hidden mid-flight.
  setTimeout(() => {
    if (!finished && clone.parentNode) {
      finished = true;
      cleanup();
    }
  }, DURATION + 600);
}
