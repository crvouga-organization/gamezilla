import { createSteadyEffect } from '@platform/clock-client/steady';
import { type Accessor, createSignal, useContext } from 'solid-js';
import { useScreenActive } from './screen-focus/index';
import { ScreenKeyContext } from './scroll';

type ScrollPosition = readonly [place: string, top: number];

export type CarriedScroll = {
  readonly track: (
    screen: string,
    top: () => number
  ) => { readonly top: number; readonly stop: () => void };
  readonly positions: () => readonly ScrollPosition[];
  readonly carry: (positions: readonly ScrollPosition[]) => void;
};

export function createCarriedScroll(): CarriedScroll {
  const shown = new Map<string, () => number>();
  let carried = new Map<string, number>();
  const freePlace = (screen: string): string => {
    for (let order = 0; order < shown.size; order += 1) {
      const place = `${String(order)} ${screen}`;
      if (!shown.has(place)) return place;
    }
    return `${String(shown.size)} ${screen}`;
  };
  return {
    track: (screen, top) => {
      const place = freePlace(screen);
      shown.set(place, top);
      const from = carried.get(place) ?? 0;
      return {
        top: from,
        stop: () => {
          shown.delete(place);
        },
      };
    },
    positions: () =>
      [...shown]
        .map(([place, top]): ScrollPosition => [place, top()])
        .filter(([, top]) => top > 0),
    carry: (positions) => {
      carried = new Map(positions);
    },
  };
}

export const carriedScroll = createCarriedScroll();

const TOUCHES = ['pointerdown', 'wheel', 'keydown', 'touchstart'];

function holdUntilTouched(scroller: HTMLElement, top: number): () => void {
  const held = new AbortController();
  const hold = (): void => {
    if (!held.signal.aborted) scroller.scrollTop = top;
  };
  const observer =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(hold);
  held.signal.addEventListener('abort', () => observer?.disconnect());
  for (const touch of TOUCHES)
    scroller.ownerDocument.addEventListener(touch, () => held.abort(), {
      capture: true,
      passive: true,
      signal: held.signal,
    });
  for (const part of [scroller, scroller.firstElementChild])
    if (part !== null) observer?.observe(part);
  hold();
  return () => held.abort();
}

export function useCarriedScroll(
  scope: Accessor<string | undefined>
): (scroller: HTMLElement) => void {
  const screen = useContext(ScreenKeyContext);
  const active = useScreenActive();
  const [scrollerEl, setScrollerEl] = createSignal<HTMLElement>();
  createSteadyEffect(
    () => ({
      scroller: active() ? scrollerEl() : undefined,
      place: screen === null ? undefined : `${screen()} ${scope() ?? ''}`,
    }),
    ({ scroller, place }) => {
      if (scroller === undefined || place === undefined) return undefined;
      const tracked = carriedScroll.track(place, () => scroller.scrollTop);
      if (tracked.top <= 0) return tracked.stop;
      const release = holdUntilTouched(scroller, tracked.top);
      return () => {
        release();
        tracked.stop();
      };
    }
  );
  return setScrollerEl;
}
