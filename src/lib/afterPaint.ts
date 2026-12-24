/**
 * Runs `run` once what has just been drawn is on the screen. A tab in the background draws nothing,
 * so it waits no longer than 200 ms. Returns a function that calls it off.
 */
export function afterPaint(run: () => void): () => void {
  let timer = 0;
  let limit = 0;
  const once = () => {
    clearTimeout(timer);
    clearTimeout(limit);
    run();
  };
  const frame = requestAnimationFrame(() => { timer = window.setTimeout(once); });
  limit = window.setTimeout(() => { cancelAnimationFrame(frame); once(); }, 200);
  return () => { cancelAnimationFrame(frame); clearTimeout(timer); clearTimeout(limit); };
}
