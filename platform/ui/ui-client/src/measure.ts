import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import { type Accessor, createEffect, createSignal, flush } from 'solid-js';
import type { ElementHandle } from './element-handle';
import { createElementHandle } from './element-handle';
import { whenInPage } from './when-in-page';

type ResizeObserverHandle = Pick<
  ResizeObserver,
  'observe' | 'unobserve' | 'disconnect'
>;

export type FrameScheduler = Pick<
  Window,
  'requestAnimationFrame' | 'cancelAnimationFrame'
>;

export type FrameBatchPhase = 'read' | 'write';

type FrameBatch = {
  frame: number | null;
  reads: Set<() => void>;
  writes: Set<() => void>;
  activeReads?: Set<() => void> | undefined;
  activeWrites?: Set<() => void> | undefined;
  draining: 'none' | 'read' | 'write';
  readonly drain: () => void;
};
const frameBatches = new WeakMap<object, FrameBatch>();

function createFrameBatch(): FrameBatch {
  const batch: FrameBatch = {
    frame: null,
    reads: new Set(),
    writes: new Set(),
    draining: 'none',
    drain: () => {
      batch.frame = null;
      const reads = batch.reads;
      batch.reads = new Set();
      batch.activeReads = reads;
      batch.draining = 'read';
      try {
        for (const task of reads) task();
        batch.activeReads = undefined;
        batch.draining = 'write';
        const writes = batch.writes;
        batch.writes = new Set();
        batch.activeWrites = writes;
        for (const task of writes) task();
      } finally {
        batch.activeReads = undefined;
        batch.activeWrites = undefined;
        batch.draining = 'none';
      }
    },
  };
  return batch;
}

export function scheduleFrameBatch(
  view: FrameScheduler,
  run: () => void,
  phase: FrameBatchPhase = 'read'
): void {
  let batch = frameBatches.get(view);
  if (batch === undefined) {
    batch = createFrameBatch();
    frameBatches.set(view, batch);
  }
  if (phase === 'read') batch.reads.add(run);
  else batch.writes.add(run);
  if (batch.frame !== null) return;
  if (phase === 'write' && batch.draining === 'read') return;
  batch.frame = view.requestAnimationFrame(batch.drain);
}

export function cancelFrameBatch(view: FrameScheduler, run: () => void): void {
  const batch = frameBatches.get(view);
  if (batch === undefined) return;
  batch.reads.delete(run);
  batch.writes.delete(run);
  batch.activeReads?.delete(run);
  batch.activeWrites?.delete(run);
  if (
    batch.reads.size === 0 &&
    batch.writes.size === 0 &&
    batch.frame !== null
  ) {
    view.cancelAnimationFrame(batch.frame);
    batch.frame = null;
  }
}

export function createFrameResizeObserver(
  view: FrameScheduler,
  apply: (entries: readonly ResizeObserverEntry[]) => void,
  options?: { readonly phase?: FrameBatchPhase }
): ResizeObserverHandle | undefined {
  if (typeof ResizeObserver === 'undefined') return undefined;
  const phase = options?.phase ?? 'read';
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
    scheduleFrameBatch(view, flushEntries, phase);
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
  return whenInPage(element, (view) => {
    const observer = createFrameResizeObserver(view, (entries) =>
      apply(entries[0])
    );
    observer?.observe(element);
    return () => observer?.disconnect();
  });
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
  const active = useScreenActive();
  const source = createElementHandle<'measure'>();
  const [width, setWidth] = createSignal(0);
  const [height, setHeight] = createSignal(0);
  createEffect(
    () => (active() ? source.element() : undefined),
    (element) => {
      if (element === undefined) return undefined;
      const apply = (entry?: ResizeObserverEntry): void => {
        const box = readEntryBox(element, entry);
        setWidth(box.width);
        setHeight(box.height);
      };
      const onLayout = (): void => apply();
      element.addEventListener(ELEMENT_LAYOUT_EVENT, onLayout);
      const stop = whenInPage(element, () => {
        if (initial === 'immediate' || typeof ResizeObserver === 'undefined')
          apply();
        return observeElementResize(element, apply);
      });
      return () => {
        element.removeEventListener(ELEMENT_LAYOUT_EVENT, onLayout);
        stop();
      };
    }
  );
  return { target: source.handle, width, height };
}

export type FitReader = () => number | undefined;
export type FitResults = Map<FitReader, number | undefined>;
type ReaderCollection = ReadonlySet<FitReader> | ReadonlyMap<FitReader, number>;

const SETTLE_PASSES = 6;

function readGroup(readers: ReadonlySet<FitReader>): FitResults {
  const values: FitResults = new Map();
  for (const read of readers) values.set(read, read());
  return values;
}

function readAll(readers: ReadonlySet<FitReader>): FitResults {
  const values = readGroup(readers);
  flush();
  return values;
}

function sameResults(
  previous: FitResults | undefined,
  values: FitResults
): boolean {
  if (previous === undefined) return false;
  for (const [reader, value] of values) {
    if (!previous.has(reader) || previous.get(reader) !== value) return false;
  }
  return true;
}

function maxPasses(readers: ReaderCollection, reader: FitReader): number {
  return 'get' in readers
    ? (readers.get(reader) ?? SETTLE_PASSES)
    : SETTLE_PASSES;
}

function settle(readers: ReaderCollection, initial?: FitResults): FitResults {
  const active = new Set(readers.keys());
  const latest: FitResults = new Map(initial);
  let previous = initial;
  for (
    let pass = initial === undefined ? 0 : 1;
    pass < SETTLE_PASSES && active.size > 0;
    pass++
  ) {
    const values = readAll(active);
    for (const [reader, value] of values) {
      latest.set(reader, value);
      if (value !== undefined && pass + 1 >= maxPasses(readers, reader))
        active.delete(reader);
    }
    if (sameResults(previous, values)) return latest;
    previous = values;
  }
  return latest;
}

function settlePrioritized(
  readers: ReaderCollection,
  deferred: ReadonlySet<FitReader>,
  run: (group: ReaderCollection) => FitResults
): FitResults {
  if (deferred.size === 0) return run(readers);
  const primary = new Map<FitReader, number>();
  const after = new Map<FitReader, number>();
  for (const read of readers.keys()) {
    (deferred.has(read) ? after : primary).set(read, maxPasses(readers, read));
  }
  const combined: FitResults = new Map();
  for (const group of [primary, after]) {
    if (group.size === 0) continue;
    for (const [read, value] of run(group)) combined.set(read, value);
  }
  return combined;
}

function needsUndefinedRetry(
  values: FitResults,
  previous: FitResults | undefined
): boolean {
  for (const [reader, value] of values) {
    if (
      value === undefined &&
      (!previous?.has(reader) || previous.get(reader) !== undefined)
    )
      return true;
  }
  return false;
}

function settleGroupOnce(
  group: ReadonlySet<FitReader>,
  previous: FitResults | undefined
): { readonly results: FitResults; readonly changed: boolean } {
  const first = readGroup(group);
  const changed = !sameResults(previous, first);
  const retry = needsUndefinedRetry(first, previous);
  if (changed || retry) flush();
  return { results: retry ? settle(group, first) : first, changed };
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const NON_LAYOUT_ATTRIBUTES = new Set([
  'data-tight',
  'tabindex',
  'aria-live',
  'aria-atomic',
  'aria-label',
  'aria-describedby',
  'aria-pressed',
]);

function isInteriorSvgMutation(record: MutationRecord, el: Element): boolean {
  if (el.namespaceURI !== SVG_NAMESPACE) return false;
  if (el.localName !== 'svg') return true;
  return record.type === 'childList' || record.type === 'characterData';
}

function isVisuallyHiddenMutation(
  record: MutationRecord,
  el: Element
): boolean {
  const hidden = el.closest('.sr-only');
  if (hidden === null) return false;
  return !(
    record.type === 'attributes' &&
    record.attributeName === 'class' &&
    el === hidden
  );
}

function recordAffectsLayout(record: MutationRecord): boolean {
  if (record.type === 'attributes') {
    if (record.attributeName === 'data-board-fits') return true;
    if (
      record.attributeName !== null &&
      NON_LAYOUT_ATTRIBUTES.has(record.attributeName)
    )
      return false;
  }
  const el =
    record.target instanceof Element
      ? record.target
      : record.target.parentElement;
  if (el === null) return true;
  return (
    !isInteriorSvgMutation(record, el) && !isVisuallyHiddenMutation(record, el)
  );
}

export const fitSettle = {
  passes: SETTLE_PASSES,
  settle,
  settlePrioritized,
  settleGroupOnce,
  recordAffectsLayout,
} as const;
