import { createSteadyEffect } from '@platform/clock-client/steady';
import { createSignal } from 'solid-js';
import type { ElementHandle } from './element-handle';
import { createElementHandle } from './element-handle';
import { dropFocus, focusedElement, moveFocus } from './move-focus';
import { revealInScroller } from './scroll';

export type FocusTarget = ElementHandle<'focus'>;

type FocusOptions = {
  readonly preventScroll?: boolean | undefined;
};

export type FocusHandle = {
  readonly target: FocusTarget;
  readonly focus: (options?: FocusOptions) => boolean;
  readonly blur: () => void;
  readonly mounted: () => boolean;
};

export function createFocusTarget(): FocusHandle {
  const source = createElementHandle<'focus'>();
  return {
    target: source.handle,
    focus(options) {
      const element = source.current();
      if (element === undefined) return false;
      moveFocus(element, { preventScroll: options?.preventScroll === true });
      return true;
    },
    blur() {
      dropFocus(source.current());
    },
    mounted: () => source.element() !== undefined,
  };
}

export function createFocusContinuation(
  initial: 'idle' | 'pending',
  reveal: boolean
) {
  const source = createElementHandle<'focus'>();
  const [waiting, request] = createSignal(initial === 'pending');
  let origin: Element | null = null;
  const resume = () => {
    if (reveal) origin = focusedElement(document);
    request(true);
  };
  createSteadyEffect(
    () => waiting() && source.element() !== undefined,
    (ready) => {
      const element = ready && source.current();
      if (!element) return;
      const page = element.ownerDocument;
      const focused = reveal && focusedElement(page);
      const moved = focused && focused !== page.body && focused !== origin;
      origin = null;
      request(false);
      if (moved) return;
      moveFocus(element, { preventScroll: true });
      if (reveal && page.activeElement === element)
        revealInScroller(element, {
          behavior: 'instant',
          block: 'nearest',
          inline: 'nearest',
        });
    }
  );
  return { target: source.handle, resume };
}
