import { startTransition, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useLocation, useNavigationType } from 'react-router-dom';
import { afterPaint } from '@/lib/afterPaint';
import { scrollPositions } from '@/lib/scrollPositions';

/** Parts that are still to be drawn, from the top of the page down. */
let waiting: (() => void)[] = [];
let drawing = false;

function next() {
  const draw = waiting.shift();
  drawing = Boolean(draw);
  if (!draw) return;
  startTransition(draw);
  afterPaint(next);
}

/** Draws at once what is still waiting, for somebody who asks for a place further down. */
export function drawRest(): void {
  flushSync(() => waiting.splice(0).forEach((draw) => draw()));
}

/**
 * A part of a page that is below a phone's first screen. It is drawn after what stands above it, one part
 * at a time: drawn all at once, a product page kept a slow phone busy for so long that a tap had to wait.
 * A wider screen shows more and is faster, and somebody who has scrolled already, or comes back to a place
 * further down, must not find it empty: they get the whole page at once.
 */
export default function Later({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  const { key } = useLocation();
  const openedOrBack = useNavigationType() === 'POP';
  const [due, setDue] = useState(() => window.innerWidth >= 768 || (openedOrBack && (scrollPositions.get(key) ?? window.scrollY) > 0));

  useEffect(() => {
    if (due) return;
    const draw = () => setDue(true);
    waiting.push(draw);
    if (!drawing) {
      drawing = true;
      afterPaint(next);
    }
    return () => { waiting = waiting.filter((other) => other !== draw); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once: a part that is there stays
  }, []);

  return due ? children : fallback;
}

/** Product cards: six fill a phone's first screen, the others follow in steps of as many. */
export function CardsInSteps({ children }: { children: ReactElement[] }) {
  const steps = Array.from({ length: Math.ceil(children.length / 6) }, (_, i) => children.slice(i * 6, i * 6 + 6));
  return <>{steps.map((cards, i) => (i === 0 ? cards : <Later key={i}>{cards}</Later>))}</>;
}
