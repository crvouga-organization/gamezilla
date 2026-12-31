import {
  cancelFrameBatch,
  type FitReader,
  type FitResults,
  type FrameScheduler,
  fitSettle,
  scheduleFrameBatch,
} from './measure';

export {
  cancelFrameBatch,
  createFrameResizeObserver,
  observeElementResize,
  scheduleFrameBatch,
} from './measure';

type SettleOptions = {
  readonly passes?: number | undefined;
  readonly after?: boolean | undefined;
};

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
  const results = fitSettle.settlePrioritized(
    pending,
    started.deferred,
    fitSettle.settle
  );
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
        fitSettle.settlePrioritized(pending, started.deferred, fitSettle.settle)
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
  current.readers.set(read, options?.passes ?? fitSettle.passes);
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
  readonly readers: Map<FitReader, number>;
  readonly deferred: Set<FitReader>;
  readonly mutations: Set<Pick<MutationObserver, 'takeRecords'>>;
  readonly pauses: Set<(results: FitResults) => void>;
  readonly runFrame: () => void;
  scheduled: boolean;
  full: boolean;
  primaryPending: boolean;
  afterPending: boolean;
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
  const existing = fitting.get(view);
  if (existing !== undefined) return existing;
  const current: Fitting = {
    readers: new Map(),
    deferred: new Set(),
    mutations: new Set(),
    pauses: new Set(),
    runFrame: () => runFittingFrame(view, current),
    scheduled: false,
    full: false,
    primaryPending: false,
    afterPending: false,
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
    fitSettle.settlePrioritized(
      shared.readers,
      shared.deferred,
      fitSettle.settle
    )
  );
}

function splitReaders(shared: Fitting): {
  readonly primary: Set<FitReader>;
  readonly after: Set<FitReader>;
} {
  const primary = new Set<FitReader>();
  const after = new Set<FitReader>();
  for (const read of shared.readers.keys()) {
    (shared.deferred.has(read) ? after : primary).add(read);
  }
  return { primary, after };
}

function canDeferAfter(
  shared: Fitting,
  after: ReadonlySet<FitReader>,
  primaryChanged: boolean
): boolean {
  if (!primaryChanged || shared.last === undefined) return false;
  for (const read of after) {
    if (!shared.last.has(read)) return false;
  }
  return true;
}

function queueAfterFrame(view: FrameScheduler, shared: Fitting): void {
  shared.afterPending = true;
  if (shared.scheduled) return;
  shared.scheduled = true;
  scheduleFrameBatch(view, shared.runFrame, 'write');
}

function mergeResults(target: FitResults, source: FitResults): void {
  for (const [read, value] of source) target.set(read, value);
}

function settleOncePerFrame(view: FrameScheduler, shared: Fitting): FitResults {
  const { primary, after } = splitReaders(shared);
  const combined: FitResults = new Map();
  let primaryChanged = false;
  if (primary.size > 0) {
    const settled = fitSettle.settleGroupOnce(primary, shared.last);
    primaryChanged = settled.changed;
    mergeResults(combined, settled.results);
  }
  if (after.size > 0) {
    if (primary.size > 0 && canDeferAfter(shared, after, primaryChanged)) {
      for (const read of after) combined.set(read, shared.last?.get(read));
      queueAfterFrame(view, shared);
    } else {
      shared.afterPending = false;
      mergeResults(
        combined,
        fitSettle.settleGroupOnce(after, shared.last).results
      );
    }
  }
  return finishFitting(shared, combined);
}

function settleDeferredOnly(shared: Fitting): FitResults {
  const after = new Set<FitReader>();
  for (const read of shared.deferred) {
    if (shared.readers.has(read)) after.add(read);
  }
  if (after.size === 0) return new Map();
  const { results } = fitSettle.settleGroupOnce(after, shared.last);
  shared.last ??= new Map();
  for (const [read, value] of results) shared.last.set(read, value);
  for (const observer of shared.mutations) observer.takeRecords();
  return results;
}

function hasCachedFits(shared: Fitting): boolean {
  if (shared.last === undefined) return false;
  for (const reader of shared.readers.keys()) {
    if (!shared.last.has(reader)) return false;
  }
  return true;
}

function runFittingFrame(view: FrameScheduler, current: Fitting): void {
  // A mutation can join a resize in either order. Keep cached composite
  // reads off the frame that writes a new room size.
  const needsFull =
    current.full && (!current.primaryPending || !hasCachedFits(current));
  const onlyAfter =
    current.afterPending && !needsFull && !current.primaryPending;
  current.scheduled = false;
  current.full = false;
  current.primaryPending = false;
  current.afterPending = false;
  current.turn = undefined;
  const results = needsFull
    ? settleFitting(current)
    : onlyAfter
      ? settleDeferredOnly(current)
      : settleOncePerFrame(view, current);
  for (const pause of current.pauses) pause(results);
}

function settleOnceInTurn(view: FrameScheduler, shared: Fitting): FitResults {
  if (shared.turn !== undefined) return shared.turn;
  if (shared.scheduled && !shared.full) {
    shared.primaryPending = false;
    if (!shared.afterPending) {
      shared.scheduled = false;
      cancelFrameBatch(view, shared.runFrame);
    }
  }
  const results = hasCachedFits(shared)
    ? settleOncePerFrame(view, shared)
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
  else current.primaryPending = true;
  if (current.scheduled) return;
  current.scheduled = true;
  scheduleFrameBatch(view, current.runFrame, 'write');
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
  if (current.readers.size > 0 || !current.scheduled) return;
  cancelFrameBatch(view, current.runFrame);
  current.scheduled = false;
  current.full = false;
  current.primaryPending = false;
  current.afterPending = false;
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
        fitSettle.recordAffectsLayout(record) &&
        (filter === undefined || filter(record))
    );
    if (relevant) settleAtNextPaint(view, current);
  });
}

export type FitObserver = {
  observe(element: Element, options?: { readonly mutations?: boolean }): void;
  disconnect(): void;
};

const MISSED_CHANGES_IN_A_ROW = 20;

function createPausedResizeObserver(
  view: FrameScheduler,
  shared: Fitting,
  read: FitReader,
  watched: {
    readonly targets: ReadonlySet<Element>;
    readonly roomChanged: (() => boolean) | undefined;
  }
) {
  const { targets } = watched;
  let missed = 0;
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
  const changedWhilePaused = (): boolean => {
    const changed = watched.roomChanged?.() === true;
    missed = changed ? missed + 1 : 0;
    return changed && missed <= MISSED_CHANGES_IN_A_ROW;
  };
  const observer = new ResizeObserver(() => {
    if (reobserving) {
      reobserving = false;
      if (!changedWhilePaused()) return;
    } else missed = 0;
    if (frame !== null) return;
    const next = settleOnceInTurn(view, shared).get(read);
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
    readonly passes?: number | undefined;
    readonly roomChanged?: () => boolean;
  }
): FitObserver | undefined {
  if (typeof ResizeObserver === 'undefined') return undefined;
  const targets = new Set<Element>();
  const watchedMutations = new Set<Element>();
  const shared = fittingFor(view);
  shared.readers.set(read, options?.passes ?? fitSettle.passes);
  if (options?.after === true) shared.deferred.add(read);
  const resized = createPausedResizeObserver(view, shared, read, {
    targets,
    roomChanged: options?.roomChanged,
  });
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
