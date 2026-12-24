import { flush } from 'solid-js';

export type FitReader = () => number | undefined;
export type FitResults = Map<FitReader, number | undefined>;
export type ReaderCollection =
  | ReadonlySet<FitReader>
  | ReadonlyMap<FitReader, number>;

export const SETTLE_PASSES = 6;

export function readGroup(readers: ReadonlySet<FitReader>): FitResults {
  const values: FitResults = new Map();
  for (const read of readers) values.set(read, read());
  return values;
}

export function readAll(readers: ReadonlySet<FitReader>): FitResults {
  const values = readGroup(readers);
  flush();
  return values;
}

export function sameResults(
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

export function settle(
  readers: ReaderCollection,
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

export function settlePrioritized(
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

export function needsUndefinedRetry(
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

export function settleGroupOnce(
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

export function recordAffectsLayout(record: MutationRecord): boolean {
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
