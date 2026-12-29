import { duration, easing } from '@platform/ui-shared/motion';
import { createEffect, createSignal } from 'solid-js';
import { observeElementResize } from './observe-element-resize';
import { useOptionalReducedMotion } from './theme-context/index';

const SEEN_PX = 1;
const HEAD_CHANGES: MutationObserverInit = {
  attributeFilter: ['style'],
  characterData: true,
  childList: true,
  subtree: true,
};

type Slide = { readonly left: () => number; readonly stop: () => void };
type Tops = ReadonlyMap<HTMLElement, number>;

function slideFrom(part: HTMLElement, from: number): Slide {
  const motion = part.animate(
    [{ transform: `translateY(${String(from)}px)` }, { transform: 'none' }],
    { duration: duration.normal, easing: easing.standard }
  );
  return {
    left: () =>
      from * (1 - (motion.effect?.getComputedTiming().progress ?? 1)),
    stop: () => motion.cancel(),
  };
}

function createSlides(
  below: HTMLElement,
  parts: () => readonly HTMLElement[],
  still: () => boolean
) {
  const running = new WeakMap<HTMLElement, Slide>();
  const measure = (): Tops =>
    new Map([...parts(), below].map((part) => [part, part.offsetTop]));
  let tops: Tops = new Map();
  return {
    note: (): void => {
      tops = measure();
    },
    settle: (): void => {
      const before = tops;
      tops = measure();
      const place = tops.get(below) ?? 0;
      const moved = (before.get(below) ?? place) - place;
      if (Math.abs(moved) < SEEN_PX || still()) return;
      for (const [part, top] of tops) {
        const slide = running.get(part);
        const from = (before.get(part) ?? top + moved) - top;
        const visible = from + (slide?.left() ?? 0);
        slide?.stop();
        running.set(part, slideFrom(part, visible));
      }
    },
  };
}

export type SlideBelow = {
  /** The column with the head first and what stands below it after. */
  readonly column: (element: HTMLElement) => void;
  /** What stands below. Wrap it if it scrolls or clips itself. */
  readonly below: (element: HTMLElement) => void;
};

/**
 * Slides everything under a head to its new place when the head grows or
 * shrinks (a banner that comes, a notice that goes). Each part keeps its
 * place in the frame of the change and arrives a moment later, so nothing
 * jumps away under a finger or an eye. `head` selects the parts of the head
 * that move with it. Under reduced motion they take their place at once.
 */
export function createSlideBelow(head: string): SlideBelow {
  const reduced = useOptionalReducedMotion();
  const [column, setColumn] = createSignal<HTMLElement>();
  const [below, setBelow] = createSignal<HTMLElement>();
  createEffect(
    () => ({ host: column(), body: below() }),
    ({ host, body }) => {
      if (host === undefined || body === undefined) return undefined;
      if (typeof MutationObserver === 'undefined') return undefined;
      const slides = createSlides(
        body,
        () => [...host.querySelectorAll<HTMLElement>(head)],
        () => reduced?.() === true
      );
      const watch = (observer: MutationObserver): void => {
        observer.observe(host, { childList: true });
        const rows = [...host.children];
        for (const row of rows.slice(0, rows.indexOf(body)))
          observer.observe(row, HEAD_CHANGES);
      };
      const observer = new MutationObserver(() => {
        watch(observer);
        slides.settle();
      });
      watch(observer);
      const stop = observeElementResize(body, slides.note);
      return () => {
        stop();
        observer.disconnect();
      };
    }
  );
  return { column: setColumn, below: setBelow };
}
