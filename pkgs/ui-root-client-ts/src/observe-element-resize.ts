import { flush } from 'solid-js';

type ResizeObserverHandle = Pick<
  ResizeObserver,
  'observe' | 'unobserve' | 'disconnect'
>;
type FrameScheduler = Pick<
  Window,
  'requestAnimationFrame' | 'cancelAnimationFrame'
>;

type FrameBatch = {
  frame: number | null;
  readonly tasks: Set<() => void>;
};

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

type FitReader = () => number | undefined;

type SettleOptions = {
  readonly passes?: number | undefined;
};

const SETTLE_PASSES = 6;

type FitResults = Map<FitReader, number | undefined>;

function readAll(readers: ReadonlySet<FitReader>): {
  readonly key: string;
  readonly values: FitResults;
} {
  const values: FitResults = new Map();
  const fits: (number | undefined)[] = [];
  for (const read of readers) {
    const value = read();
    values.set(read, value);
    fits.push(value);
  }
  flush();
  return { key: fits.join(' '), values };
}

function readerFinishedPass(
  readers: ReadonlySet<FitReader> | ReadonlyMap<FitReader, number>,
  reader: FitReader,
  value: number | undefined,
  pass: number
): boolean {
  if (!(readers instanceof Map) || value === undefined) return false;
  return pass + 1 >= (readers.get(reader) ?? SETTLE_PASSES);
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

function settle(
  readers: ReadonlySet<FitReader> | ReadonlyMap<FitReader, number>
): FitResults {
  const active = new Set(readers.keys());
  const latest: FitResults = new Map();
  let previous: FitResults | undefined;
  for (let pass = 0; pass < SETTLE_PASSES && active.size > 0; pass++) {
    const { values } = readAll(active);
    for (const [reader, value] of values) {
      latest.set(reader, value);
      if (readerFinishedPass(readers, reader, value, pass))
        active.delete(reader);
    }
    if (sameResults(previous, values)) return latest;
    previous = values;
  }
  return latest;
}

type Settling = {
  readonly readers: Map<FitReader, number>;
  frame: number | null;
  microtaskQueued: boolean;
  microtaskResults: FitResults | undefined;
};

const settling = new WeakMap<object, Settling>();

function unsettledReaders(started: Settling): Map<FitReader, number> {
  const previous = started.microtaskResults;
  if (previous === undefined) return new Map(started.readers);
  const pending = new Map<FitReader, number>();
  for (const [read, passes] of started.readers) {
    if (!previous.has(read) || previous.get(read) === undefined)
      pending.set(read, passes);
  }
  return pending;
}

function runPendingSettle(started: Settling): void {
  const pending = unsettledReaders(started);
  if (pending.size === 0) return;
  const results = settle(pending);
  if (started.microtaskResults === undefined) {
    started.microtaskResults = results;
    return;
  }
  for (const [read, value] of results)
    started.microtaskResults.set(read, value);
}

function queueSettleMicrotask(started: Settling): void {
  if (started.microtaskQueued) return;
  started.microtaskQueued = true;
  queueMicrotask(() => {
    if (!started.microtaskQueued) return;
    started.microtaskQueued = false;
    runPendingSettle(started);
  });
}

function needsPaintRetry(started: Settling): boolean {
  const previous = started.microtaskResults;
  if (previous === undefined) return true;
  for (const read of started.readers.keys()) {
    if (!previous.has(read) || previous.get(read) === undefined) return true;
  }
  return false;
}

function startSettling(view: FrameScheduler): Settling {
  const started: Settling = {
    readers: new Map(),
    frame: null,
    microtaskQueued: false,
    microtaskResults: undefined,
  };
  settling.set(view, started);
  started.frame = view.requestAnimationFrame(() => {
    settling.delete(view);
    if (needsPaintRetry(started)) settle(started.readers);
  });
  return started;
}

export function flushPendingSettle(
  view: FrameScheduler | null | undefined
): void {
  if (view == null) return;
  const started = settling.get(view);
  if (started === undefined || !started.microtaskQueued) return;
  started.microtaskQueued = false;
  runPendingSettle(started);
}

export function settleBeforePaint(
  view: FrameScheduler,
  read: FitReader,
  options?: SettleOptions
): () => void {
  const current = settling.get(view) ?? startSettling(view);
  current.readers.set(read, options?.passes ?? SETTLE_PASSES);
  current.microtaskResults?.delete(read);
  queueSettleMicrotask(current);
  return () => {
    current.readers.delete(read);
    current.microtaskResults?.delete(read);
    if (current.readers.size > 0 || current.frame === null) return;
    view.cancelAnimationFrame(current.frame);
    if (settling.get(view) === current) settling.delete(view);
  };
}

type Fitting = {
  readonly readers: Set<FitReader>;
  readonly mutationObservers: Set<Pick<MutationObserver, 'takeRecords'>>;
  readonly pauseResize: Set<(results: FitResults) => void>;
  frame: number | null;
  fullSettle: boolean;
  turnResults: FitResults | undefined;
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
    mutationObservers: new Set(),
    pauseResize: new Set(),
    frame: null,
    fullSettle: false,
    turnResults: undefined,
  };
  fitting.set(view, current);
  return current;
}

function drainMutationObservers(shared: Fitting): void {
  for (const observer of shared.mutationObservers) observer.takeRecords();
}

function settleFitting(shared: Fitting): FitResults {
  const results = settle(shared.readers);
  drainMutationObservers(shared);
  return results;
}

function settleOncePerFrame(shared: Fitting): FitResults {
  const { values } = readAll(shared.readers);
  for (const value of values.values()) {
    if (value === undefined) return settleFitting(shared);
  }
  drainMutationObservers(shared);
  return values;
}

function settleOnceInTurn(shared: Fitting): FitResults {
  if (shared.turnResults !== undefined) return shared.turnResults;
  const results = settleFitting(shared);
  shared.turnResults = results;
  queueMicrotask(() => {
    if (shared.turnResults === results) shared.turnResults = undefined;
  });
  return results;
}

function settleAtNextPaint(
  view: FrameScheduler,
  current: Fitting,
  full = true
): void {
  if (full) current.fullSettle = true;
  if (current.frame !== null) return;
  current.frame = view.requestAnimationFrame(() => {
    const needsFull = current.fullSettle;
    current.frame = null;
    current.fullSettle = false;
    current.turnResults = undefined;
    const results = needsFull
      ? settleFitting(current)
      : settleOncePerFrame(current);
    for (const pause of current.pauseResize) pause(results);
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
  if (current.readers.size > 0 || current.frame === null) return;
  view.cancelAnimationFrame(current.frame);
  current.frame = null;
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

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
  if (
    record.type === 'attributes' &&
    record.attributeName === 'data-board-fits'
  )
    return true;
  const el =
    record.target instanceof Element
      ? record.target
      : record.target.parentElement;
  if (el === null) return true;
  if (isInteriorSvgMutation(record, el)) return false;
  if (isVisuallyHiddenMutation(record, el)) return false;
  return true;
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
  options?: { readonly mutationsFilter?: (record: MutationRecord) => boolean }
): FitObserver | undefined {
  if (typeof ResizeObserver === 'undefined') return undefined;
  const targets = new Set<Element>();
  const watchedMutations = new Set<Element>();
  const shared = fittingFor(view);
  shared.readers.add(read);
  const resized = createPausedResizeObserver(view, shared, read, targets);
  shared.pauseResize.add(resized.syncAfterPaint);
  const changes = watchChanges(view, shared, options?.mutationsFilter);
  if (changes !== undefined) shared.mutationObservers.add(changes);
  const ancestorWatched = (element: Element): boolean => {
    for (const existing of watchedMutations) {
      if (existing === element || existing.contains(element)) return true;
    }
    return false;
  };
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
      shared.pauseResize.delete(resized.syncAfterPaint);
      if (changes !== undefined) shared.mutationObservers.delete(changes);
      leaveFitting(view, shared, read);
      changes?.disconnect();
      resized.disconnect();
    },
  };
}
