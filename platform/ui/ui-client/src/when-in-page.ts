type Stop = () => void;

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
