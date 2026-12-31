import { createSteadyEffect } from '@platform/clock-client/steady';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import { type Accessor, createSignal } from 'solid-js';
import { cancelFrameBatch, scheduleFrameBatch } from './measure';
import { bodyScrolledPastTop } from './screen-base-logic';

export function useBodyScrolled(
  root: () => HTMLElement | undefined
): Accessor<boolean> {
  const active = useScreenActive();
  const [scrolled, setScrolled] = createSignal(false);
  let current = false;
  createSteadyEffect(
    () => (active() ? root() : undefined),
    (host) => {
      if (host === undefined) return undefined;
      const updateFromTarget = (target: HTMLElement): void => {
        const pastTop = target.scrollTop > 0;
        if (pastTop === current) return;
        const next = bodyScrolledPastTop(target);
        if (next === undefined) return;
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
        if (!initial?.isConnected) return;
        current =
          initial.scrollTop > 0 && (bodyScrolledPastTop(initial) ?? false);
        setScrolled(current);
      };
      if (initial !== null && view !== null) {
        scheduleFrameBatch(view, readInitial, 'read');
      }
      host.addEventListener('scroll', onScroll, {
        capture: true,
        passive: true,
      });
      return () => {
        if (initial !== null && view !== null)
          cancelFrameBatch(view, readInitial);
        host.removeEventListener('scroll', onScroll, { capture: true });
      };
    }
  );
  return scrolled;
}
