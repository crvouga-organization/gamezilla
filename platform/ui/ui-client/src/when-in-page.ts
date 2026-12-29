type Stop = () => void;

/**
 * Starts something that needs its element on the page (to measure it, or to
 * listen on its document), at once or as soon as the element is inserted.
 * A part whose file arrives late can run its effects before it is inserted.
 * Until then its document is a template's: it has no window, and nothing
 * pressed on the page reaches it.
 */
export function whenInPage(
  element: Element,
  start: (view: Window & typeof globalThis) => Stop | undefined
): Stop {
  let stop: Stop | undefined;
  const begin = (): boolean => {
    const view = element.ownerDocument.defaultView;
    if (view === null) return false;
    stop = start(view);
    return true;
  };
  if (begin()) return () => stop?.();
  const arrival = new MutationObserver(() => {
    if (begin()) arrival.disconnect();
  });
  arrival.observe(document, { childList: true, subtree: true });
  return () => {
    arrival.disconnect();
    stop?.();
  };
}
