import { createElement, lazy, useState, type ComponentType, type ReactElement } from 'react';

export interface LazyPage {
  (): ReactElement;
  /** Fetches the page's code. A page drawn after that shows at once. */
  load: () => Promise<unknown>;
}

/**
 * A page whose code is fetched when it is first shown. React.lazy alone draws the loading
 * placeholder for a moment even when the code is already here; the page a visitor lands on
 * is fetched before the first drawing (App.tsx, landingReady), so it must not blink.
 */
export function lazyPage(get: () => Promise<{ default: ComponentType }>): LazyPage {
  let arrived: ComponentType | undefined;
  const load = () => get().then((page) => { arrived = page.default; return page; });
  const Later = lazy(load);
  function Page() {
    // Chosen once: changing over while the page is open would start it anew.
    const [Shown] = useState<ComponentType>(() => arrived ?? Later);
    return createElement(Shown);
  }
  Page.load = load;
  return Page;
}
