import { createBoundedCache } from '@platform/cache-shared/bounded-cache';
import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  type Accessor,
  createContext,
  createMemo,
  createSignal,
  useContext,
} from 'solid-js';
import type { ElementHandle } from './element-handle';
import { createElementHandle } from './element-handle';
import { useScreenActive } from './screen-focus/index';

const MAX_ANCESTOR_DEPTH = 512;

export function nearestAncestor(
  element: HTMLElement,
  matches: (ancestor: HTMLElement) => boolean
): HTMLElement | null {
  let at = element.parentElement;
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && at !== null; depth++) {
    if (matches(at)) return at;
    at = at.parentElement;
  }
  return null;
}

export type ScrollTarget = ElementHandle<'scroll'>;

type ScrollEdge = 'start' | 'center' | 'end' | 'nearest';

type ScrollIntoViewOptions = {
  readonly behavior?: 'smooth' | 'instant' | undefined;
  readonly block?: ScrollEdge | undefined;
  readonly inline?: ScrollEdge | undefined;
  readonly scope?: 'page' | 'scroller' | undefined;
};

type Axis = 'x' | 'y';

function scrollsAlong(at: HTMLElement, axis: Axis): boolean {
  const style = getComputedStyle(at);
  const overflow = axis === 'x' ? style.overflowX : style.overflowY;
  const room =
    axis === 'x'
      ? at.scrollWidth > at.clientWidth
      : at.scrollHeight > at.clientHeight;
  return (overflow === 'auto' || overflow === 'scroll') && room;
}

function nearestScroller(element: HTMLElement, axis: Axis): HTMLElement | null {
  return nearestAncestor(element, (at) => scrollsAlong(at, axis));
}

function alignedOffset(
  element: HTMLElement,
  scroller: HTMLElement,
  axis: Axis,
  edge: ScrollEdge
): number | null {
  const item = element.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  const x = axis === 'x';
  const current = x ? scroller.scrollLeft : scroller.scrollTop;
  const size = x ? scroller.clientWidth : scroller.clientHeight;
  const start = (x ? item.left - view.left : item.top - view.top) + current;
  const length = x ? item.width : item.height;
  if (edge === 'start') return start;
  if (edge === 'end') return start + length - size;
  if (edge === 'center') return start - (size - length) / 2;
  if (start < current) return start;
  if (start + length > current + size) return start + length - size;
  return null;
}

export function revealInScroller(
  element: HTMLElement,
  options: ScrollIntoViewOptions | undefined
): void {
  const behavior = options?.behavior ?? 'smooth';
  for (const [axis, edge] of [
    ['x', options?.inline],
    ['y', options?.block],
  ] as const) {
    if (edge === undefined) continue;
    const scroller = nearestScroller(element, axis);
    if (scroller === null) continue;
    const offset = alignedOffset(element, scroller, axis, edge);
    if (offset === null) continue;
    const to = Math.max(0, offset);
    const host: { scrollTo?: HTMLElement['scrollTo'] } = scroller;
    if (host.scrollTo === undefined) {
      if (axis === 'x') scroller.scrollLeft = to;
      else scroller.scrollTop = to;
    } else
      scroller.scrollTo(
        axis === 'x' ? { left: to, behavior } : { top: to, behavior }
      );
  }
}

export type ScrollHandle = {
  readonly target: ScrollTarget;
  readonly scrollIntoView: (options?: ScrollIntoViewOptions) => boolean;
};

export function createScrollTarget(): ScrollHandle {
  const source = createElementHandle<'scroll'>();
  return {
    target: source.handle,
    scrollIntoView(options) {
      const element = source.current();
      if (element === undefined) return false;
      if (options?.scope === 'scroller') {
        revealInScroller(element, options);
        return true;
      }
      const host: { scrollIntoView?: HTMLElement['scrollIntoView'] } = element;
      if (host.scrollIntoView === undefined) return false;
      element.scrollIntoView({
        behavior: options?.behavior ?? 'smooth',
        block: options?.block ?? 'nearest',
        inline: options?.inline ?? 'nearest',
      });
      return true;
    },
  };
}

export const ScreenKeyContext = createContext<Accessor<string> | null>(null);

function useScreenKey(): Accessor<string> | undefined {
  return useContext(ScreenKeyContext) ?? undefined;
}

export const REMEMBERED_SCREEN_SCROLLS = 24;

export type ScrollMemory = {
  readonly remember: (screen: string, top: number) => void;
  readonly recall: (screen: string) => number;
  readonly forget: (screen: string) => void;
};

export function createScrollMemory(capacity: number): ScrollMemory {
  const positions = createBoundedCache<string, number>(capacity);
  return {
    remember: (screen, top) => {
      if (top > 0) positions.set(screen, top);
      else positions.delete(screen);
    },
    recall: (screen) => positions.peek(screen) ?? 0,
    forget: (screen) => {
      positions.delete(screen);
    },
  };
}

export const screenScrollMemory = createScrollMemory(REMEMBERED_SCREEN_SCROLLS);

export const ScrollMemoryContext =
  createContext<ScrollMemory>(screenScrollMemory);

export function useScrollMemory(): ScrollMemory {
  return useContext(ScrollMemoryContext);
}

const USER_INPUT_EVENTS = ['pointerdown', 'wheel', 'keydown', 'touchstart'];

export type ScrollRestoration = {
  readonly ref: (scroller: HTMLElement) => void;
  readonly onScroll: (event: Event) => void;
};

function settleAt(
  scroller: HTMLElement,
  top: number,
  arrived: () => void
): () => void {
  const reached = (): boolean => {
    scroller.scrollTop = top;
    return Math.abs(scroller.scrollTop - top) <= 1;
  };
  if (reached()) {
    arrived();
    return () => undefined;
  }
  const content = scroller.firstElementChild;
  const observer =
    typeof ResizeObserver === 'undefined' || content === null
      ? undefined
      : new ResizeObserver(() => {
          if (reached()) arrived();
        });
  if (content !== null) observer?.observe(content);
  const giveUp = (): void => arrived();
  for (const name of USER_INPUT_EVENTS) {
    scroller.addEventListener(name, giveUp, { once: true, passive: true });
  }
  return () => {
    observer?.disconnect();
    for (const name of USER_INPUT_EVENTS) {
      scroller.removeEventListener(name, giveUp);
    }
  };
}

function scopedScrollKey(
  route: string | undefined,
  scope: string | undefined
): string | undefined {
  if (route === undefined || scope === undefined) return route;
  return JSON.stringify([route.split('?')[0], scope]);
}

export function useScrollRestoration(
  enabled: Accessor<boolean>,
  scope?: Accessor<string | undefined>
): ScrollRestoration {
  const scrollMemory = useScrollMemory();
  const screen = useScreenKey();
  const active = useScreenActive();
  const restorationKey = createMemo(() =>
    active() && enabled() ? scopedScrollKey(screen?.(), scope?.()) : undefined
  );
  const [scrollerEl, setScrollerEl] = createSignal<HTMLElement>();
  let restoring = false;
  let key: string | undefined;
  let lastTop = 0;
  createSteadyEffect(
    () => ({
      isActive: active(),
      scroller: scrollerEl(),
      nextKey: restorationKey(),
    }),
    ({ isActive, scroller, nextKey }) => {
      restoring = false;
      if (!isActive) return undefined;
      const previousKey = key;
      key = nextKey;
      if (scroller === undefined) return undefined;
      if (nextKey === undefined) {
        if (lastTop > 0) scroller.scrollTop = lastTop;
        return undefined;
      }
      const target = scrollMemory.recall(nextKey);
      if (target <= 0) {
        if (lastTop > 0 || (previousKey !== undefined && previousKey !== key)) {
          scroller.scrollTop = 0;
        }
        lastTop = 0;
        return undefined;
      }
      lastTop = target;
      restoring = true;
      let cancel = (): void => undefined;
      cancel = settleAt(scroller, target, () => {
        restoring = false;
        queueMicrotask(() => cancel());
      });
      return cancel;
    }
  );
  return {
    ref: setScrollerEl,
    onScroll: (event) => {
      if (restoring || !active()) return;
      const scroller = event.currentTarget;
      if (!(scroller instanceof HTMLElement)) return;
      lastTop = scroller.scrollTop;
      if (key !== undefined) scrollMemory.remember(key, lastTop);
    },
  };
}
