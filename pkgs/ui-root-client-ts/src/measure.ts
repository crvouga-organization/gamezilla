import { type Accessor, createEffect, createSignal } from 'solid-js';
import type { ElementHandle } from './element-handle';
import { createElementHandle } from './element-handle';

type ResizeObserverHandle = Pick<
  ResizeObserver,
  'observe' | 'unobserve' | 'disconnect'
>;

export type FrameScheduler = Pick<
  Window,
  'requestAnimationFrame' | 'cancelAnimationFrame'
>;

type FrameBatch = { frame: number | null; readonly tasks: Set<() => void> };
const frameBatches = new WeakMap<object, FrameBatch>();

function scheduleFrameBatch(view: FrameScheduler, run: () => void): void {
  let batch = frameBatches.get(view);
  if (batch === undefined) {
    batch = { frame: null, tasks: new Set() };
    frameBatches.set(view, batch);
  }
  batch.tasks.add(run);
  if (batch.frame !== null) return;
  const active = batch;
  active.frame = view.requestAnimationFrame(() => {
    active.frame = null;
    const queued = [...active.tasks];
    active.tasks.clear();
    for (const task of queued) task();
  });
}

function cancelFrameBatch(view: FrameScheduler, run: () => void): void {
  const batch = frameBatches.get(view);
  if (batch === undefined) return;
  batch.tasks.delete(run);
  if (batch.tasks.size === 0 && batch.frame !== null) {
    view.cancelAnimationFrame(batch.frame);
    batch.frame = null;
  }
}

export function createFrameResizeObserver(
  view: FrameScheduler,
  apply: (entries: readonly ResizeObserverEntry[]) => void
): ResizeObserverHandle | undefined {
  if (typeof ResizeObserver === 'undefined') return undefined;
  let scheduled = false;
  const pending = new Map<Element, ResizeObserverEntry>();
  const flushEntries = (): void => {
    scheduled = false;
    const batch = [...pending.values()];
    pending.clear();
    apply(batch);
  };
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) pending.set(entry.target, entry);
    if (scheduled) return;
    scheduled = true;
    scheduleFrameBatch(view, flushEntries);
  });
  return {
    observe: (element, options) => observer.observe(element, options),
    unobserve: (element) => {
      pending.delete(element);
      observer.unobserve(element);
    },
    disconnect: () => {
      observer.disconnect();
      if (scheduled) {
        scheduled = false;
        cancelFrameBatch(view, flushEntries);
      }
      pending.clear();
    },
  };
}

export function observeElementResize(
  element: Element,
  apply: (entry?: ResizeObserverEntry) => void
): () => void {
  const view = element.ownerDocument.defaultView;
  if (view === null) return () => undefined;
  const observer = createFrameResizeObserver(view, (entries) =>
    apply(entries[0])
  );
  observer?.observe(element);
  return () => observer?.disconnect();
}

export type MeasureTarget = ElementHandle<'measure'>;

export type Measure = {
  readonly target: MeasureTarget;
  readonly width: Accessor<number>;
  readonly height: Accessor<number>;
};

export const ELEMENT_LAYOUT_EVENT = 'ui-testing:element-layout';

function readEntryBox(
  element: HTMLElement,
  entry?: ResizeObserverEntry
): { readonly width: number; readonly height: number } {
  const border = entry?.borderBoxSize[0];
  if (border !== undefined && (border.inlineSize > 0 || border.blockSize > 0)) {
    return {
      width: Math.floor(border.inlineSize),
      height: Math.floor(border.blockSize),
    };
  }
  const rect = element.getBoundingClientRect();
  return {
    width: Math.floor(rect.width),
    height: Math.floor(rect.height),
  };
}

export function createMeasure(
  initial: 'immediate' | 'resize' = 'immediate'
): Measure {
  const source = createElementHandle<'measure'>();
  const [width, setWidth] = createSignal(0);
  const [height, setHeight] = createSignal(0);
  createEffect(source.element, (element) => {
    if (element === undefined) return undefined;
    const apply = (entry?: ResizeObserverEntry): void => {
      const box = readEntryBox(element, entry);
      setWidth(box.width);
      setHeight(box.height);
    };
    const onLayout = (): void => apply();
    if (initial === 'immediate' || typeof ResizeObserver === 'undefined')
      apply();
    element.addEventListener(ELEMENT_LAYOUT_EVENT, onLayout);
    const stop = observeElementResize(element, apply);
    return () => {
      element.removeEventListener(ELEMENT_LAYOUT_EVENT, onLayout);
      stop();
    };
  });
  return { target: source.handle, width, height };
}
