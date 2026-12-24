import { type Accessor, createSignal, onSettled } from 'solid-js';
import { cancelFrameBatch, scheduleFrameBatch } from './measure';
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
    const readInitial = (): void => {
      if (initial !== null && initial.isConnected) updateFromTarget(initial);
    };
    if (initial !== null && view !== null) {
      scheduleFrameBatch(view, readInitial, 'read');
    }
    host.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      if (initial !== null && view !== null)
        cancelFrameBatch(view, readInitial);
      host.removeEventListener('scroll', onScroll, { capture: true });
    };
  });
  return scrolled;
}
