import {
  type FitReader,
  type FitResults,
  type FrameScheduler,
  flushPendingSettle,
  mergeFitResults,
  readAll,
  settle,
  settleBeforePaint,
} from './fit-settle';

export { flushPendingSettle, settleBeforePaint };

type ResizeObserverHandle = Pick<
  ResizeObserver,
  'observe' | 'unobserve' | 'disconnect'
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

function splitFittingReaders(shared: Fitting): {
  readonly primary: Set<FitReader>;
  readonly deferred: Set<FitReader>;
} {
  const primary = new Set<FitReader>();
  const deferred = new Set<FitReader>();
  for (const read of shared.readers) {
    if (shared.deferred.has(read)) deferred.add(read);
    else primary.add(read);
  }
  return { primary, deferred };
}

function drainMutationObservers(shared: Fitting): void {
  for (const observer of shared.mutations) observer.takeRecords();
}

function settleFitting(shared: Fitting): FitResults {
  let results: FitResults;
  if (shared.deferred.size === 0) {
    results = settle(shared.readers);
  } else {
    const { primary, deferred } = splitFittingReaders(shared);
    const primaryResults: FitResults =
      primary.size > 0 ? settle(primary) : new Map();
    const deferredResults: FitResults =
      deferred.size > 0 ? settle(deferred) : new Map();
    results = mergeFitResults(primaryResults, deferredResults);
  }
  shared.last = results;
  drainMutationObservers(shared);
  return results;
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
  readers: ReadonlySet<FitReader>,
  previous: FitResults | undefined
): FitResults {
  if (readers.size === 0) return new Map();
  const first = readAll(readers);
  return needsUndefinedRetry(first, previous) ? settle(readers, first) : first;
}

function settleOncePerFrame(shared: Fitting): FitResults {
  let results: FitResults;
  if (shared.deferred.size === 0) {
    results = settleGroupOnce(shared.readers, shared.last);
  } else {
    const { primary, deferred } = splitFittingReaders(shared);
    const primaryResults = settleGroupOnce(primary, shared.last);
    const deferredResults = settleGroupOnce(deferred, shared.last);
    results = mergeFitResults(primaryResults, deferredResults);
  }
  shared.last = results;
  drainMutationObservers(shared);
  return results;
}

function settleOnceInTurn(shared: Fitting): FitResults {
  if (shared.turn !== undefined) return shared.turn;
  const results =
    shared.last === undefined
      ? settleFitting(shared)
      : settleOncePerFrame(shared);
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

const NON_LAYOUT_ATTRIBUTES = new Set([
  'data-tight',
  'tabindex',
  'aria-live',
  'aria-atomic',
  'aria-label',
  'aria-describedby',
  'aria-pressed',
]);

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
      shared.pauses.delete(resized.syncAfterPaint);
      if (changes !== undefined) shared.mutations.delete(changes);
      leaveFitting(view, shared, read);
      changes?.disconnect();
      resized.disconnect();
    },
  };
}
