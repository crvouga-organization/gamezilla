import { type Accessor, createSignal, onSettled } from 'solid-js';
import { bodyScrolledPastTop } from './screen-base-logic';

export function useBodyScrolled(
  root: () => HTMLElement | undefined
): Accessor<boolean> {
  const [scrolled, setScrolled] = createSignal(false);
  onSettled(() => {
    const host = root();
    if (host === undefined) return undefined;
    let current = false;
    const updateFromTarget = (target: HTMLElement): void => {
      if (!current && target.scrollTop === 0) return;
      if (target.scrollHeight <= target.clientHeight) return;
      const next = bodyScrolledPastTop(target);
      if (next === undefined || next === current) return;
      current = next;
      setScrolled(next);
    };
    const onScroll = (event: Event): void => {
      const target = event.target;
      if (target instanceof HTMLElement) updateFromTarget(target);
    };
    const view = host.ownerDocument.defaultView;
    const initial = host.querySelector<HTMLElement>(
      '.scroll, [data-component="VirtualList"]'
    );
    let frame: number | null = null;
    if (initial !== null && view !== null) {
      frame = view.requestAnimationFrame(() => {
        frame = null;
        if (initial.isConnected) updateFromTarget(initial);
      });
    }
    host.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      if (frame !== null && view !== null) view.cancelAnimationFrame(frame);
      host.removeEventListener('scroll', onScroll, { capture: true });
    };
  });
  return scrolled;
}
