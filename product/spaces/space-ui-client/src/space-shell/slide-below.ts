import { observeElementResize } from '@platform/ui-client/observe-element-resize';
import { useOptionalReducedMotion } from '@platform/ui-client/theme-context';
import { duration, easing } from '@platform/ui-shared/motion';
import { createEffect, createSignal } from 'solid-js';

const SEEN_PX = 1;
const FOOT_GAP_PX = 16;
const ROW_CHANGES: MutationObserverInit = {
  attributeFilter: ['style'],
  childList: true,
};
const WORD_CHANGES: MutationObserverInit = {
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

function distancesLeft(
  before: Tops,
  now: Tops,
  moved: number,
  running: WeakMap<HTMLElement, Slide>
): Map<HTMLElement, number> {
  return new Map(
    [...now].map(([part, top]) => [
      part,
      (before.get(part) ?? top + moved) -
        top +
        (running.get(part)?.left() ?? 0),
    ])
  );
}

function withFeetHeld(
  seen: ReadonlyMap<HTMLElement, number>,
  feet: readonly HTMLElement[],
  below: HTMLElement
): ReadonlyMap<HTMLElement, number> {
  const back = -(seen.get(below) ?? 0);
  const held = feet.filter((foot) => standsAtFoot(foot, below));
  return new Map([...seen, ...held.map((foot) => [foot, back] as const)]);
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
      const seen = distancesLeft(before, tops, moved, running);
      const held = feet();
      for (const part of [...tops.keys(), ...held]) running.get(part)?.stop();
      for (const [part, from] of withFeetHeld(seen, held, below))
        if (Math.abs(from) >= SEEN_PX) running.set(part, slideFrom(part, from));
    },
  };
}

export type SlideBelow = {
  readonly column: (element: HTMLElement) => void;
  readonly below: (element: HTMLElement) => void;
};

export type SlidingParts = {
  readonly head: string;
  readonly growing: string;
  readonly foot: string;
};

function watchHead(
  observer: MutationObserver,
  host: HTMLElement,
  body: HTMLElement,
  find: SlidingParts
): void {
  const rows = [...host.children];
  const above = rows.slice(0, rows.indexOf(body));
  const holders = [...host.querySelectorAll(find.head)].flatMap(
    (part) => part.parentElement ?? []
  );
  for (const row of new Set([host, ...above, ...holders]))
    observer.observe(row, ROW_CHANGES);
  for (const part of host.querySelectorAll(find.growing))
    observer.observe(part, WORD_CHANGES);
}

export function createSlideBelow(find: SlidingParts): SlideBelow {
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
        () => [...host.querySelectorAll<HTMLElement>(find.head)],
        () => [...body.querySelectorAll<HTMLElement>(find.foot)],
        () => reduced?.() === true
      );
      const observer = new MutationObserver(() => {
        watchHead(observer, host, body, find);
        slides.settle();
      });
      watchHead(observer, host, body, find);
      const stop = observeElementResize(body, slides.note);
      return () => {
        stop();
        observer.disconnect();
      };
    }
  );
  return { column: setColumn, below: setBelow };
}
