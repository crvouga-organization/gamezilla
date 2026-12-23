import { flush } from 'solid-js';
import type { FrameScheduler } from './measure';

export { createFrameResizeObserver, observeElementResize } from './measure';

type FitReader = () => number | undefined;
type SettleOptions = {
  readonly passes?: number | undefined;
  readonly after?: boolean | undefined;
};
const SETTLE_PASSES = 6;
type FitResults = Map<FitReader, number | undefined>;
type ReaderCollection = ReadonlySet<FitReader> | ReadonlyMap<FitReader, number>;

function readAll(readers: ReadonlySet<FitReader>): FitResults {
  const values: FitResults = new Map();
  for (const read of readers) values.set(read, read());
  flush();
  return values;
}

function sameResults(
  previous: FitResults | undefined,
  values: FitResults
): boolean {
  if (previous === undefined) return false;
  for (const [reader, value] of values) {
    if (previous.get(reader) !== value) return false;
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

type Settling = {
  readonly readers: Map<FitReader, number>;
  readonly deferred: Set<FitReader>;
  frame: number | null;
  queued: boolean;
  results?: FitResults | undefined;
};
const settling = new WeakMap<object, Settling>();

function unsettledReaders(started: Settling): Map<FitReader, number> {
  if (started.results === undefined) return new Map(started.readers);
  const pending = new Map<FitReader, number>();
  for (const [read, passes] of started.readers) {
    if (started.results.get(read) === undefined) pending.set(read, passes);
  }
  return pending;
}

function syncSettledFitting(view: FrameScheduler, results: FitResults): void {
  const shared = fitting.get(view);
  if (shared === undefined) return;
  const matched: FitResults = new Map();
  for (const [reader, value] of results) {
    if (value !== undefined && shared.readers.has(reader))
      matched.set(reader, value);
  }
  if (matched.size === 0) return;
  shared.last ??= new Map();
  for (const [reader, value] of matched) shared.last.set(reader, value);
  for (const observer of shared.mutations) observer.takeRecords();
  for (const pause of shared.pauses) pause(matched);
}

function runPendingSettle(view: FrameScheduler, started: Settling): void {
  const pending = unsettledReaders(started);
  if (pending.size === 0) return;
  const results = settlePrioritized(pending, started.deferred, settle);
  syncSettledFitting(view, results);
  if (started.results === undefined) {
    started.results = results;
    return;
  }
  for (const [read, value] of results) started.results.set(read, value);
}

function queueSettleMicrotask(view: FrameScheduler, started: Settling): void {
  if (started.queued) return;
  started.queued = true;
  queueMicrotask(() => {
    if (!started.queued) return;
    started.queued = false;
    runPendingSettle(view, started);
  });
}

function startSettling(view: FrameScheduler): Settling {
  const started: Settling = {
    readers: new Map(),
    deferred: new Set(),
    frame: null,
    queued: false,
  };
  settling.set(view, started);
  started.frame = view.requestAnimationFrame(() => {
    settling.delete(view);
    const pending = unsettledReaders(started);
    if (pending.size > 0) {
      syncSettledFitting(
        view,
        settlePrioritized(pending, started.deferred, settle)
      );
    }
  });
  return started;
}

export function flushPendingSettle(
  view: FrameScheduler | null | undefined
): void {
  const started = view == null ? undefined : settling.get(view);
  if (view == null || started === undefined || !started.queued) return;
  started.queued = false;
  runPendingSettle(view, started);
}

export function settleBeforePaint(
  view: FrameScheduler,
  read: FitReader,
  options?: SettleOptions
): () => void {
  const current = settling.get(view) ?? startSettling(view);
  current.readers.set(read, options?.passes ?? SETTLE_PASSES);
  if (options?.after === true) current.deferred.add(read);
  else current.deferred.delete(read);
  current.results?.delete(read);
  queueSettleMicrotask(view, current);
  return () => {
    current.readers.delete(read);
    current.deferred.delete(read);
    current.results?.delete(read);
    if (current.readers.size > 0 || current.frame === null) return;
    view.cancelAnimationFrame(current.frame);
    if (settling.get(view) === current) settling.delete(view);
  };
}

type Fitting = {
  readonly readers: Set<FitReader>;
  readonly deferred: Set<FitReader>;
  readonly mutations: Set<Pick<MutationObserver, 'takeRecords'>>;
  readonly pauses: Set<(results: FitResults) => void>;
  frame: number | null;
  full: boolean;
  turn?: FitResults | undefined;
  last?: FitResults | undefined;
};
const fitting = new WeakMap<object, Fitting>();
const CHANGES: MutationObserverInit = {
  attributes: true,
  characterData: true,
  childList: true,
  subtree: true,
};

function fittingFor(view: FrameScheduler): Fitting {
  const current = fitting.get(view) ?? {
    readers: new Set(),
    deferred: new Set(),
    mutations: new Set(),
    pauses: new Set(),
    frame: null,
    full: false,
  };
  fitting.set(view, current);
  return current;
}

function finishFitting(shared: Fitting, results: FitResults): FitResults {
  shared.last = results;
  for (const observer of shared.mutations) observer.takeRecords();
  return results;
}

function settleFitting(shared: Fitting): FitResults {
  return finishFitting(
    shared,
    settlePrioritized(shared.readers, shared.deferred, settle)
  );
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

function settleOncePerFrame(shared: Fitting): FitResults {
  return finishFitting(
    shared,
    settlePrioritized(shared.readers, shared.deferred, (group) => {
      const first = readAll(new Set(group.keys()));
      return needsUndefinedRetry(first, shared.last)
        ? settle(group, first)
        : first;
    })
  );
}

function settleOnceInTurn(shared: Fitting): FitResults {
  if (shared.turn !== undefined) return shared.turn;
  const settledAll =
    shared.last !== undefined &&
    [...shared.readers].every((reader) => shared.last?.has(reader) === true);
  const results = settledAll
    ? settleOncePerFrame(shared)
    : settleFitting(shared);
  shared.turn = results;
  queueMicrotask(() => {
    if (shared.turn === results) shared.turn = undefined;
  });
  return results;
}

function settleAtNextPaint(
  view: FrameScheduler,
  current: Fitting,
  full = true
): void {
  if (full) current.full = true;
  if (current.frame !== null) return;
  current.frame = view.requestAnimationFrame(() => {
    const needsFull = current.full;
    current.frame = null;
    current.full = false;
    current.turn = undefined;
    const results = needsFull
      ? settleFitting(current)
      : settleOncePerFrame(current);
    for (const pause of current.pauses) pause(results);
  });
}

export function scheduleFitSettle(view: FrameScheduler): void {
  const current = fitting.get(view);
  if (current === undefined || current.readers.size === 0) return;
  settleAtNextPaint(view, current, false);
}

function leaveFitting(
  view: FrameScheduler,
  current: Fitting,
  read: FitReader
): void {
  current.readers.delete(read);
  current.deferred.delete(read);
  current.last?.delete(read);
  if (current.readers.size > 0 || current.frame === null) return;
  view.cancelAnimationFrame(current.frame);
  current.frame = null;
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

function watchChanges(
  view: FrameScheduler,
  current: Fitting,
  filter?: (record: MutationRecord) => boolean
):
  | Pick<MutationObserver, 'observe' | 'disconnect' | 'takeRecords'>
  | undefined {
  if (typeof MutationObserver === 'undefined') return undefined;
  return new MutationObserver((records) => {
    const relevant = records.some(
      (record) =>
        recordAffectsLayout(record) && (filter === undefined || filter(record))
    );
    if (relevant) settleAtNextPaint(view, current);
  });
}

export type FitObserver = {
  observe(element: Element, options?: { readonly mutations?: boolean }): void;
  disconnect(): void;
};

function createPausedResizeObserver(
  view: FrameScheduler,
  shared: Fitting,
  read: FitReader,
  targets: ReadonlySet<Element>
) {
  let fit: number | undefined;
  let frame: number | null = null;
  let reobserving = false;
  const pause = (): void => {
    if (frame !== null) return;
    observer.disconnect();
    frame = view.requestAnimationFrame(() => {
      frame = null;
      reobserving = true;
      for (const target of targets) observer.observe(target);
    });
  };
  const observer = new ResizeObserver(() => {
    if (reobserving) {
      reobserving = false;
      return;
    }
    if (frame !== null) return;
    const next = settleOnceInTurn(shared).get(read);
    if (next === fit) return;
    fit = next;
    pause();
  });
  return {
    observe: (element: Element): void => {
      if (frame !== null) return;
      reobserving = false;
      observer.observe(element);
    },
    syncAfterPaint: (results: FitResults): void => {
      if (!results.has(read)) return;
      fit = results.get(read);
      if (targets.size > 0) pause();
    },
    disconnect: (): void => {
      observer.disconnect();
      if (frame !== null) view.cancelAnimationFrame(frame);
      frame = null;
      reobserving = false;
    },
  };
}

export function createFitObserver(
  view: FrameScheduler,
  read: FitReader,
  options?: {
    readonly mutationsFilter?: (record: MutationRecord) => boolean;
    readonly after?: boolean;
  }
): FitObserver | undefined {
  if (typeof ResizeObserver === 'undefined') return undefined;
  const targets = new Set<Element>();
  const watchedMutations = new Set<Element>();
  const shared = fittingFor(view);
  shared.readers.add(read);
  if (options?.after === true) shared.deferred.add(read);
  const resized = createPausedResizeObserver(view, shared, read, targets);
  shared.pauses.add(resized.syncAfterPaint);
  const changes = watchChanges(view, shared, options?.mutationsFilter);
  if (changes !== undefined) shared.mutations.add(changes);
  const ancestorWatched = (element: Element): boolean =>
    [...watchedMutations].some(
      (existing) => existing === element || existing.contains(element)
    );
  return {
    observe: (element, observeOptions) => {
      targets.add(element);
      if (
        changes !== undefined &&
        observeOptions?.mutations !== false &&
        !ancestorWatched(element)
      ) {
        watchedMutations.add(element);
        changes.observe(element, CHANGES);
      }
      resized.observe(element);
    },
    disconnect: () => {
      targets.clear();
      watchedMutations.clear();
      shared.pauses.delete(resized.syncAfterPaint);
      if (changes !== undefined) shared.mutations.delete(changes);
      leaveFitting(view, shared, read);
      changes?.disconnect();
      resized.disconnect();
    },
  };
}
