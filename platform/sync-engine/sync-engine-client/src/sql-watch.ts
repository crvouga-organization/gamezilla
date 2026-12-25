import type { Timers } from '@platform/clock-shared/types';
import { isEqual } from '@platform/equal-shared/is-equal';
import type {
  SqlClient,
  WatchPatch,
} from '@platform/sql-client-shared/interface';
import { queryProjector } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import { errorChainMessageMatches } from '@platform/sync-engine-shared/error-cause-chain';
import type { TableChangeBus } from './table-change-bus';

export type ScheduleNotify = (notify: () => void) => void;

export const WATCH_RETRY_FIRST_MS = 250;
export const WATCH_RETRY_MAX_MS = 5000;

const notifySynchronously: ScheduleNotify = (notify) => notify();

export type SqlWatchHandle<T extends Record<string, unknown>> = {
  readonly getSnapshot: () => readonly T[];
  readonly getHydrated: () => boolean;
  readonly isCurrent: () => boolean;
  readonly subscribe: (listener: () => void) => () => void;
  readonly close: () => void;
};

export function queryTableNames(sqlText: string): ReadonlySet<string> {
  const tables = new Set<string>();
  const matcher = /\b(?:FROM|JOIN)\s+["`[]?([a-z_][a-z0-9_]*)/giu;
  for (const match of sqlText.matchAll(matcher)) {
    const table = match[1];
    if (table !== undefined) tables.add(table);
  }
  return tables;
}

function intersects(
  dependencies: ReadonlySet<string>,
  changed: ReadonlySet<string>
): boolean {
  if (dependencies.size === 0) return true;
  for (const table of changed) {
    if (dependencies.has(table)) return true;
  }
  return false;
}

function logWatchError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  console.warn(`SQL watch refresh failed: ${message}`);
}

export type SqlWatchArgs<T extends Record<string, unknown>> = {
  readonly db: Pick<SqlClient, 'query'>;
  readonly bus: TableChangeBus;
  readonly query: Sql<T>;
  readonly timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  readonly scheduleNotify?: ScheduleNotify;
  readonly initialSnapshot?: readonly T[] | undefined;
};

type WatchState<T extends Record<string, unknown>> = {
  readonly args: SqlWatchArgs<T>;
  readonly scheduleNotify: ScheduleNotify;
  readonly listeners: Set<() => void>;
  readonly dependencies: ReadonlySet<string>;
  readonly rerun: () => void;
  snapshot: readonly T[];
  hydrated: boolean;
  closed: boolean;
  reading: boolean;
  pending: boolean;
  retryTimer: unknown;
  failures: number;
  version: string | null;
};

function notifyListeners<T extends Record<string, unknown>>(
  watch: WatchState<T>
): void {
  watch.scheduleNotify(() => {
    for (const listener of watch.listeners) listener();
  });
}

function scheduleRetry<T extends Record<string, unknown>>(
  watch: WatchState<T>
): void {
  if (watch.closed || watch.retryTimer !== null) return;
  const delay = Math.min(
    WATCH_RETRY_FIRST_MS * 2 ** watch.failures,
    WATCH_RETRY_MAX_MS
  );
  watch.failures += 1;
  watch.retryTimer = watch.args.timers.setTimeout(() => {
    watch.retryTimer = null;
    watch.rerun();
  }, delay);
}

function sameRow(
  previous: Record<string, unknown>,
  next: Record<string, unknown>
): boolean {
  if (previous === next) return true;
  if (
    Object.getPrototypeOf(previous) !== Object.prototype ||
    Object.getPrototypeOf(next) !== Object.prototype
  )
    return isEqual(previous, next);
  const keys = Object.keys(previous);
  const nextKeys = Object.keys(next);
  if (keys.length !== nextKeys.length) return false;
  for (const [i, key] of keys.entries()) {
    if (key !== nextKeys[i]) return isEqual(previous, next);
    const left = previous[key];
    const right = next[key];
    if (Object.is(left, right)) continue;
    if (typeof left !== 'object' || typeof right !== 'object') return false;
    return isEqual(previous, next);
  }
  return true;
}

function publishRows<T extends Record<string, unknown>>(
  watch: WatchState<T>,
  next: readonly T[]
): void {
  if (!watch.hydrated || watch.snapshot.length === 0) {
    if (watch.hydrated && next.length === 0) return;
    watch.snapshot = next;
    watch.hydrated = true;
    notifyListeners(watch);
    return;
  }
  let changed = watch.snapshot.length !== next.length;
  const shared = next.map((row, index) => {
    const previous = watch.snapshot[index];
    if (previous !== undefined && sameRow(previous, row)) return previous;
    changed = true;
    return row;
  });
  if (!changed) return;
  watch.snapshot = shared;
  watch.hydrated = true;
  notifyListeners(watch);
}

function clearRetry<T extends Record<string, unknown>>(
  watch: WatchState<T>
): void {
  watch.failures = 0;
  if (watch.retryTimer !== null)
    watch.args.timers.clearTimeout(watch.retryTimer);
  watch.retryTimer = null;
}

function forget<T extends Record<string, unknown>>(
  watch: WatchState<T>,
  base: string | null
): void {
  if (base === null) return;
  void queryProjector(watch.args.db)
    ?.read({
      sql: 'SELECT 1',
      values: [],
      projection: { kind: 'forget', base },
    })
    .catch(() => undefined);
}

async function readProjected<T extends Record<string, unknown>>(
  watch: WatchState<T>,
  projector: NonNullable<ReturnType<typeof queryProjector>>
): Promise<void> {
  const { query, db } = watch.args;
  const base = watch.version;
  const version = projector.version();
  const result = await projector.read({
    sql: query.sql,
    values: query.values,
    projection: { kind: 'watch', base, version },
  });
  if (watch.closed) return forget(watch, version);
  clearRetry(watch);
  watch.version = version;
  if (isRows<T>(result)) return publishRows(watch, result);
  const next = applyWatchPatch(watch.snapshot, base, result);
  if (next === null) {
    watch.version = null;
    forget(watch, version);
    const rows = await db.query(query);
    if (!watch.closed) publishRows(watch, rows);
  } else if (next !== watch.snapshot) {
    watch.snapshot = next;
    notifyListeners(watch);
  }
}

async function refreshWatch<T extends Record<string, unknown>>(
  watch: WatchState<T>
): Promise<void> {
  if (watch.closed) return;
  if (watch.reading) {
    watch.pending = true;
    return;
  }
  watch.reading = true;
  try {
    const projector = queryProjector(watch.args.db);
    if (projector !== undefined) return await readProjected(watch, projector);
    const rows = await watch.args.db.query(watch.args.query);
    if (watch.closed) return;
    clearRetry(watch);
    publishRows(watch, rows);
  } catch (error) {
    if (watch.closed) return;
    scheduleRetry(watch);
    if (
      errorChainMessageMatches(
        error,
        /^SQLite (page released|worker terminated)$/
      )
    )
      return;
    throw error;
  } finally {
    watch.reading = false;
    if (watch.pending) {
      watch.pending = false;
      watch.rerun();
    }
  }
}

function closeWatch<T extends Record<string, unknown>>(
  watch: WatchState<T>,
  disposeBus: () => void
): void {
  watch.closed = true;
  forget(watch, watch.version);
  watch.version = null;
  if (watch.retryTimer !== null)
    watch.args.timers.clearTimeout(watch.retryTimer);
  watch.retryTimer = null;
  disposeBus();
  watch.listeners.clear();
}

export function createSqlWatch<T extends Record<string, unknown>>(
  args: SqlWatchArgs<T>
): SqlWatchHandle<T> {
  const hasWarmSnapshot = args.initialSnapshot !== undefined;
  const watch: WatchState<T> = {
    args,
    scheduleNotify: args.scheduleNotify ?? notifySynchronously,
    listeners: new Set<() => void>(),
    dependencies: queryTableNames(args.query.sql),
    rerun: () => {
      void refreshWatch(watch).catch(logWatchError);
    },
    snapshot: args.initialSnapshot ?? [],
    hydrated: hasWarmSnapshot,
    closed: false,
    reading: false,
    pending: false,
    retryTimer: null,
    failures: 0,
    version: null,
  };
  const disposeBus = args.bus.subscribe((changed) => {
    if (intersects(watch.dependencies, changed)) watch.rerun();
  });
  if (!hasWarmSnapshot) watch.rerun();

  return {
    getSnapshot: () => watch.snapshot,
    getHydrated: () => watch.hydrated,
    isCurrent: () =>
      watch.hydrated &&
      !watch.reading &&
      !watch.pending &&
      watch.retryTimer === null,
    subscribe: (listener) => {
      watch.listeners.add(listener);
      return () => watch.listeners.delete(listener);
    },
    close: () => closeWatch(watch, disposeBus),
  };
}

type Row = Record<string, unknown>;
function isRow<T extends Row>(value: unknown): value is T {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRows<T extends Row>(value: unknown): value is T[] {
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

function applyWatchPatch<T extends Row>(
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
