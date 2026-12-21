import { flush } from 'solid-js';

type ResizeObserverHandle = Pick<
  ResizeObserver,
  'observe' | 'unobserve' | 'disconnect'
>;
type FrameScheduler = Pick<
  Window,
  'requestAnimationFrame' | 'cancelAnimationFrame'
>;

export function createFrameResizeObserver(
  view: FrameScheduler,
  apply: (entries: readonly ResizeObserverEntry[]) => void
): ResizeObserverHandle | undefined {
  if (typeof ResizeObserver === 'undefined') return undefined;
  let frame: number | null = null;
  const pending = new Map<Element, ResizeObserverEntry>();
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) pending.set(entry.target, entry);
    if (frame !== null) return;
    frame = view.requestAnimationFrame(() => {
      frame = null;
      const batch = [...pending.values()];
      pending.clear();
      apply(batch);
    });
  });
  return {
    observe: (element, options) => observer.observe(element, options),
    unobserve: (element) => {
      pending.delete(element);
      observer.unobserve(element);
    },
    disconnect: () => {
      observer.disconnect();
      if (frame !== null) view.cancelAnimationFrame(frame);
      frame = null;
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

function settle(readers: ReadonlySet<FitReader>): FitResults {
  let last: string | undefined;
  let latest: FitResults = new Map();
  for (let pass = 0; pass < SETTLE_PASSES; pass++) {
    const { key, values } = readAll(readers);
    latest = values;
    if (key === last) return latest;
    last = key;
  }
  return latest;
}

type Settling = {
  readonly readers: Set<FitReader>;
  frame: number | null;
  microtaskRan: boolean;
  microtaskResults: FitResults | undefined;
};

const settling = new WeakMap<object, Settling>();

function needsPaintRetry(started: Settling): boolean {
  const previous = started.microtaskResults;
  if (previous === undefined) return true;
  for (const read of started.readers) {
    if (!previous.has(read) || previous.get(read) === undefined) return true;
  }
  return false;
}

function startSettling(view: FrameScheduler): Settling {
  const started: Settling = {
    readers: new Set(),
    frame: null,
    microtaskRan: false,
    microtaskResults: undefined,
  };
  settling.set(view, started);
  queueMicrotask(() => {
    if (started.microtaskRan) return;
    started.microtaskRan = true;
    started.microtaskResults = settle(started.readers);
  });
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
  if (started === undefined || started.microtaskRan) return;
  started.microtaskRan = true;
  started.microtaskResults = settle(started.readers);
}

export function settleBeforePaint(
  view: FrameScheduler,
  read: FitReader
): () => void {
  const current = settling.get(view) ?? startSettling(view);
  current.readers.add(read);
  return () => {
    current.readers.delete(read);
    if (current.readers.size > 0 || current.frame === null) return;
    view.cancelAnimationFrame(current.frame);
    if (settling.get(view) === current) settling.delete(view);
  };
}

type Fitting = {
  readonly readers: Set<FitReader>;
  frame: number | null;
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
    frame: null,
    turnResults: undefined,
  };
  fitting.set(view, current);
  return current;
}

function settleOnceInTurn(shared: Fitting): FitResults {
  if (shared.turnResults !== undefined) return shared.turnResults;
  const results = settle(shared.readers);
  shared.turnResults = results;
  queueMicrotask(() => {
    if (shared.turnResults === results) shared.turnResults = undefined;
  });
  return results;
}

function settleAtNextPaint(view: FrameScheduler, current: Fitting): void {
  if (current.frame !== null) return;
  current.frame = view.requestAnimationFrame(() => {
    current.frame = null;
    current.turnResults = undefined;
    settle(current.readers);
  });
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
): Pick<MutationObserver, 'observe' | 'disconnect'> | undefined {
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
  let fit: number | undefined;
  let frame: number | null = null;
  const observer = new ResizeObserver(() => {
    if (frame !== null) return;
    const next = settleOnceInTurn(shared).get(read);
    if (next === fit) return;
    fit = next;
    observer.disconnect();
    frame = view.requestAnimationFrame(() => {
      frame = null;
      for (const target of targets) observer.observe(target);
    });
  });
  const changes = watchChanges(view, shared, options?.mutationsFilter);
  const ancestorWatched = (element: Element): boolean => {
    for (const existing of watchedMutations) {
      if (existing === element || existing.contains(element)) return true;
    }
    return false;
  };
  return {
    observe: (element, options) => {
      targets.add(element);
      if (
        changes !== undefined &&
        options?.mutations !== false &&
        !ancestorWatched(element)
      ) {
        watchedMutations.add(element);
        changes.observe(element, CHANGES);
      }
      if (frame === null) observer.observe(element);
    },
    disconnect: () => {
      targets.clear();
      watchedMutations.clear();
      leaveFitting(view, shared, read);
      changes?.disconnect();
      observer.disconnect();
      if (frame !== null) view.cancelAnimationFrame(frame);
      frame = null;
    },
  };
}
