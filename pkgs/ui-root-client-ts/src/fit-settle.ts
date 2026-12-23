import { flush } from 'solid-js';

export type FrameScheduler = Pick<
  Window,
  'requestAnimationFrame' | 'cancelAnimationFrame'
>;

export type FitReader = () => number | undefined;

export type SettleOptions = {
  readonly passes?: number | undefined;
  readonly after?: boolean | undefined;
};

const SETTLE_PASSES = 6;

export type FitResults = Map<FitReader, number | undefined>;

export function readAll(readers: ReadonlySet<FitReader>): FitResults {
  const values: FitResults = new Map();
  for (const read of readers) values.set(read, read());
  flush();
  return values;
}

export function mergeFitResults(
  first: FitResults,
  second: FitResults
): FitResults {
  const combined: FitResults = new Map(first);
  for (const [read, value] of second) combined.set(read, value);
  return combined;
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

function maxPasses(
  readers: ReadonlySet<FitReader> | ReadonlyMap<FitReader, number>,
  reader: FitReader
): number {
  return 'get' in readers
    ? (readers.get(reader) ?? SETTLE_PASSES)
    : SETTLE_PASSES;
}

export function settle(
  readers: ReadonlySet<FitReader> | ReadonlyMap<FitReader, number>,
  initial?: FitResults
): FitResults {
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

type Settling = {
  readonly readers: Map<FitReader, number>;
  readonly deferred: Set<FitReader>;
  frame: number | null;
  queued: boolean;
  results?: FitResults | undefined;
};

const settling = new WeakMap<object, Settling>();

function unsettledReaders(started: Settling): Map<FitReader, number> {
  const previous = started.results;
  if (previous === undefined) return new Map(started.readers);
  const pending = new Map<FitReader, number>();
  for (const [read, passes] of started.readers) {
    if (previous.get(read) === undefined) pending.set(read, passes);
  }
  return pending;
}

function settleOrderedMap(
  readers: ReadonlyMap<FitReader, number>,
  deferred: ReadonlySet<FitReader>
): FitResults {
  if (deferred.size === 0) return settle(readers);
  const primary = new Map<FitReader, number>();
  const after = new Map<FitReader, number>();
  for (const [read, passes] of readers) {
    if (deferred.has(read)) after.set(read, passes);
    else primary.set(read, passes);
  }
  const primaryResults: FitResults =
    primary.size > 0 ? settle(primary) : new Map();
  const deferredResults: FitResults =
    after.size > 0 ? settle(after) : new Map();
  return mergeFitResults(primaryResults, deferredResults);
}

function runPendingSettle(started: Settling): void {
  const pending = unsettledReaders(started);
  if (pending.size === 0) return;
  const results = settleOrderedMap(pending, started.deferred);
  if (started.results === undefined) {
    started.results = results;
    return;
  }
  for (const [read, value] of results) started.results.set(read, value);
}

function queueSettleMicrotask(started: Settling): void {
  if (started.queued) return;
  started.queued = true;
  queueMicrotask(() => {
    if (!started.queued) return;
    started.queued = false;
    runPendingSettle(started);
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
    if (unsettledReaders(started).size > 0)
      settleOrderedMap(started.readers, started.deferred);
  });
  return started;
}

export function flushPendingSettle(
  view: FrameScheduler | null | undefined
): void {
  const started = view == null ? undefined : settling.get(view);
  if (started === undefined || !started.queued) return;
  started.queued = false;
  runPendingSettle(started);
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
  queueSettleMicrotask(current);
  return () => {
    current.readers.delete(read);
    current.deferred.delete(read);
    current.results?.delete(read);
    if (current.readers.size > 0 || current.frame === null) return;
    view.cancelAnimationFrame(current.frame);
    if (settling.get(view) === current) settling.delete(view);
  };
}
