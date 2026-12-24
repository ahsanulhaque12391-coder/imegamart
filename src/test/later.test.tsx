import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Later, { CardsInSteps, drawRest } from '@/components/common/Later';

const wide = window.innerWidth;
const screenOf = (width: number) => Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
const page = () => render(
  <MemoryRouter>
    <p>top</p>
    <Later fallback={<i>place kept</i>}><p>middle</p></Later>
    <Later><p>bottom</p></Later>
  </MemoryRouter>,
);

afterEach(() => {
  // What was still to come is drawn, so that the next test starts with an empty queue.
  if (vi.isFakeTimers()) act(() => { vi.runAllTimers(); });
  vi.useRealTimers();
  screenOf(wide);
});

describe("what is below a phone's first screen", () => {
  it('is drawn after the top, one part after the other', () => {
    vi.useFakeTimers();
    screenOf(390);
    page();
    expect(screen.getByText('top')).toBeTruthy();
    expect(screen.getByText('place kept')).toBeTruthy();
    const order: string[] = [];
    for (let i = 0; i < 40; i++) {
      act(() => { vi.advanceTimersByTime(16); });
      for (const text of ['middle', 'bottom']) if (screen.queryByText(text) && !order.includes(text)) order.push(text);
      if (order.length === 1) expect(screen.queryByText('bottom')).toBeNull();
    }
    expect(order).toEqual(['middle', 'bottom']);
    expect(screen.queryByText('place kept')).toBeNull();
  });

  it('is there at once for somebody who asks for a place further down', () => {
    vi.useFakeTimers();
    screenOf(390);
    page();
    act(() => drawRest());
    expect(screen.getByText('middle')).toBeTruthy();
    expect(screen.getByText('bottom')).toBeTruthy();
  });

  it('is there at once on a wider screen', () => {
    screenOf(1280);
    page();
    expect(screen.getByText('bottom')).toBeTruthy();
  });

  it('draws the first six cards with the page and every card in the end', () => {
    vi.useFakeTimers();
    screenOf(390);
    render(<MemoryRouter><CardsInSteps>{Array.from({ length: 14 }, (_, i) => <b key={i}>{`card ${i}`}</b>)}</CardsInSteps></MemoryRouter>);
    expect(screen.getAllByText(/^card/)).toHaveLength(6);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.getAllByText(/^card/).map((el) => el.textContent)).toEqual(Array.from({ length: 14 }, (_, i) => `card ${i}`));
  });
});
