import type { Timers } from '@platform/clock-shared/types';
import type {
  SqlClient,
  WatchProgram,
} from '@platform/sql-client-shared/interface';
import { queryProjector } from '@platform/sql-client-shared/interface';
import { prepareSqliteProgram } from '@platform/sql-client-shared/statements';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { errorChainMessageMatches } from '@platform/sync-engine-shared/error-cause-chain';
import { WatchRows } from './sql-watch-rows';
import type { TableChangeBus } from './table-change-bus';

declare const __SQLITE_TRANSACTION_PROGRAM__: string | undefined;
const moduleName =
  typeof __SQLITE_TRANSACTION_PROGRAM__ === 'string'
    ? __SQLITE_TRANSACTION_PROGRAM__
    : undefined;
const programs = new WeakMap<Sql<unknown>, WatchProgram>();

export function withWatchProgram<T>(
  query: Sql<T>,
  name: string,
  module = moduleName
) {
  if (!module) return query;
  const projected = sql<T>`${query}`;
  programs.set(projected, { name, module });
  return projected;
}

function watchProgram(query: Sql<unknown>) {
  return programs.get(query);
}

export function watchKey(query: Sql<unknown>) {
  const program = watchProgram(query);
  const base = query.sql + '\0' + JSON.stringify(query.values);
  return program ? base + '\0' + JSON.stringify(program) : base;
}

export type ScheduleNotify = (notify: () => void) => void;

export const WATCH_RETRY_FIRST_MS = 250;
export const WATCH_RETRY_MAX_MS = 5000;

const notifySynchronously: ScheduleNotify = (notify) => notify();

export type SqlWatchHandle<T extends Record<string, unknown>> = {
  readonly getSnapshot: () => readonly T[];
  readonly getRows: () => WatchRows<T>;
  readonly getHydrated: () => boolean;
  readonly isCurrent: () => boolean;
  readonly subscribe: (listener: () => void) => () => void;
  readonly close: () => void;
};

const FIRST_TABLE = /\b(?:FROM|JOIN)\s+["`[]?([a-z_][a-z0-9_]*)["`\]]?/giu;
const NEXT_TABLE =
  /(?:\s+(?:AS\s+)?[a-z_][a-z0-9_]*)?\s*,\s*["`[]?([a-z_][a-z0-9_]*)["`\]]?/iuy;

export function queryTableNames(sqlText: string): ReadonlySet<string> {
  const tables = new Set<string>();
  for (const first of sqlText.matchAll(FIRST_TABLE)) {
    let end = first.index;
    let found: RegExpExecArray | null = first;
    for (let read = 0; found !== null && read < sqlText.length; read += 1) {
      const table = found[1];
      if (table !== undefined) tables.add(table);
      end += found[0].length;
      NEXT_TABLE.lastIndex = end;
      found = NEXT_TABLE.exec(sqlText);
    }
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
  readonly initialSnapshot?: readonly T[] | WatchRows<T> | undefined;
};

type WatchState<T extends Record<string, unknown>> = {
  readonly args: SqlWatchArgs<T>;
  readonly scheduleNotify: ScheduleNotify;
  readonly listeners: Set<() => void>;
  readonly dependencies: ReadonlySet<string>;
  readonly rerun: () => void;
  snapshot: WatchRows<T>;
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

function publishRows<T extends Record<string, unknown>>(
  watch: WatchState<T>,
  next: WatchRows<T> | null
): void {
  if (next === null) throw new TypeError('Expected SQL watch rows');
  clearRetry(watch);
  if (watch.hydrated && next === watch.snapshot) return;
  watch.snapshot = next;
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
  const program = watchProgram(query);
  if (program !== undefined) {
    const prep = prepareSqliteProgram(db, program.module, {
      kind: 'prepare',
      target: 'base',
    });
    if (prep !== undefined) await prep;
  }
  const result = await projector.read({
    sql: query.sql,
    values: query.values,
    projection: {
      kind: 'watch',
      base,
      version,
      ...(program ? { program } : {}),
    },
  });
  if (watch.closed) return forget(watch, version);
  const next = Array.isArray(result)
    ? watch.snapshot.replace(result)
    : watch.snapshot.patch(base, result);
  if (next !== null) {
    watch.version = version;
    return publishRows(watch, next);
  }
  watch.version = null;
  forget(watch, version);
  const rows = await db.query(query);
  if (!watch.closed) publishRows(watch, watch.snapshot.replace(rows));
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
    publishRows(watch, watch.snapshot.replace(rows));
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
    snapshot: WatchRows.initial(args.initialSnapshot ?? []),
    hydrated: hasWarmSnapshot,
    closed: false,
    reading: false,
    pending: false,
    retryTimer: null,
    failures: 0,
    version: null,
  };
  let lastCommit: symbol | undefined;
  const disposeBus = args.bus.subscribe((changed, commit) => {
    if (commit !== undefined && commit === lastCommit) return;
    if (!intersects(watch.dependencies, changed)) return;
    lastCommit = commit;
    watch.rerun();
  });
  if (!hasWarmSnapshot) watch.rerun();

  return {
    getSnapshot: () => watch.snapshot.array(),
    getRows: () => watch.snapshot,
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
