import { duration, easing } from '@platform/ui-shared/motion';
import { createEffect, createSignal } from 'solid-js';
import { observeElementResize } from './observe-element-resize';
import { useOptionalReducedMotion } from './theme-context/index';

const SEEN_PX = 1;
const FOOT_GAP_PX = 16;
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
    left: () => from * (1 - (motion.effect?.getComputedTiming().progress ?? 1)),
    stop: () => motion.cancel(),
  };
}

function standsAtFoot(part: HTMLElement, body: HTMLElement): boolean {
  const gap =
    body.getBoundingClientRect().bottom - part.getBoundingClientRect().bottom;
  return Math.abs(gap) < FOOT_GAP_PX;
}

function createSlides(
  below: HTMLElement,
  parts: () => readonly HTMLElement[],
  feet: () => readonly HTMLElement[],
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
      const seen = new Map(
        [...tops].map(([part, top]) => [
          part,
          (before.get(part) ?? top + moved) -
            top +
            (running.get(part)?.left() ?? 0),
        ])
      );
      const held = feet();
      for (const part of [...tops.keys(), ...held]) running.get(part)?.stop();
      for (const foot of held)
        if (standsAtFoot(foot, below)) seen.set(foot, -(seen.get(below) ?? 0));
      for (const [part, from] of seen) running.set(part, slideFrom(part, from));
    },
  };
}

export type SlideBelow = {
  readonly column: (element: HTMLElement) => void;
  readonly below: (element: HTMLElement) => void;
};

export function createSlideBelow(head: string, foot: string): SlideBelow {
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
        () => [...body.querySelectorAll<HTMLElement>(foot)],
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
