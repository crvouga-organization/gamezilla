import type { WatchPatch } from '@platform/sql-client-shared/query-projection';

type Row = Record<string, unknown>;
function isRow<T extends Row>(value: unknown): value is T {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isRows<T extends Row>(value: unknown): value is T[] {
  return Array.isArray(value) && value.every(isRow);
}

function validPatch<T extends Row>(
  value: unknown,
  base: string | null
): value is WatchPatch<T> {
  return (
    base !== null &&
    isRow(value) &&
    value['base'] === base &&
    typeof value['length'] === 'number' &&
    Number.isSafeInteger(value['length']) &&
    value['length'] >= 0 &&
    Array.isArray(value['changes']) &&
    value['changes'].every(
      (change: unknown) =>
        Array.isArray(change) &&
        change.length === 2 &&
        Number.isSafeInteger(change[0]) &&
        (Number.isSafeInteger(change[1]) || isRow(change[1]))
    )
  );
}

export function applyWatchPatch<T extends Row>(
  previous: readonly T[],
  base: string | null,
  value: unknown
): readonly T[] | null {
  if (!validPatch<T>(value, base)) return null;
  const { length, changes } = value;
  if (length === previous.length && changes.length === 0) return previous;
  if (length > previous.length + changes.length) return null;
  return patchRows(previous, value);
}

function patchRows<T extends Row>(
  previous: readonly T[],
  { length, changes }: WatchPatch<T>
): readonly T[] | null {
  const next = previous.slice(0, length);
  let last = -1;
  for (const [index, change] of changes) {
    if (index <= last || index >= length || index > next.length) return null;
    const row = typeof change === 'number' ? previous[change] : change;
    if (row === undefined) return null;
    next[index] = row;
    last = index;
  }
  return next.length === length ? next : null;
}
