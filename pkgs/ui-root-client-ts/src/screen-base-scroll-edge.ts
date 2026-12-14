import { type Accessor, createSignal, onSettled } from 'solid-js';
import { bodyScrolledPastTop } from './screen-base-logic';

export function useBodyScrolled(
  root: () => HTMLElement | undefined
): Accessor<boolean> {
  const [scrolled, setScrolled] = createSignal(false);
  onSettled(() => {
    const host = root();
    if (host === undefined) return undefined;
    const updateFromTarget = (target: HTMLElement): void => {
      if (target.scrollHeight <= target.clientHeight) return;
      const next = bodyScrolledPastTop(target);
      if (next !== undefined)
        setScrolled((prev) => (prev === next ? prev : next));
    };
    const onScroll = (event: Event): void => {
      const target = event.target;
      if (target instanceof HTMLElement) updateFromTarget(target);
    };
    const initial = host.querySelector<HTMLElement>(
      '.scroll, [data-component="VirtualList"]'
    );
    if (initial !== null) updateFromTarget(initial);
    host.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () =>
      host.removeEventListener('scroll', onScroll, { capture: true });
  });
  return scrolled;
}
