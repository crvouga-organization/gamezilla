import type { Assert } from '@platform/assert-shared/assert';
import { hotAssert } from '@platform/assert-shared/hot-asserts';
import type { Timers } from '@platform/clock-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import type { ScheduleNotify } from './sql-watch';
import { createSqlWatch, queryTableNames } from './sql-watch';
import { WatchRows } from './sql-watch-rows';
import type { SqlWatchSubscription } from './sync-engine-port';
import type { TableChangeBus } from './table-change-bus';

const MAX_WARM_SNAPSHOTS = 64;

function isRowObject(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}

export function isRowRecords<T extends Record<string, unknown>>(
  rows: readonly unknown[]
): rows is T[] {
  return rows.every(isRowObject);
}

function watchQueryKey(sql: string, paramsKey: string): string {
  return `${sql}\0${paramsKey}`;
}

export type WatchSqlHandle<
  T extends Record<string, unknown> = Record<string, unknown>,
> = {
  getSnapshot(): readonly T[];
  getRows?(): WatchRows<T>;
  getHydrated(): boolean;
  isCurrent(): boolean;
  subscribe(listener: () => void): () => void;
  close(): void;
};

type RegistryEntry = {
  readonly handle: WatchSqlHandle;
  readonly listeners: Set<() => void>;
  disposeHandleSub: () => void;
  refCount: number;
};

type OpenWatchSql = (query: Sql<Record<string, unknown>>) => WatchSqlHandle;

type OnCloseWatchSql = (
  key: string,
  query: Sql<Record<string, unknown>>,
  handle: WatchSqlHandle
) => void;

function getOrCreateEntry(
  entries: Map<string, RegistryEntry>,
  open: OpenWatchSql,
  query: Sql<Record<string, unknown>>
): RegistryEntry {
  const key = watchQueryKey(query.sql, JSON.stringify(query.values));
  const existing = entries.get(key);
  if (existing !== undefined) {
    return existing;
  }
  const handle = open(query);
  const listeners = new Set<() => void>();
  const entry: RegistryEntry = {
    handle,
    listeners,
    refCount: 0,
    disposeHandleSub: handle.subscribe(() => {
      for (const listener of listeners) {
        listener();
      }
    }),
  };
  entries.set(key, entry);
  return entry;
}

type Snapshot<T extends Record<string, unknown>> = WatchRows<T> | readonly T[];

function snapshotOf(handle: WatchSqlHandle): Snapshot<Record<string, unknown>> {
  return handle.getRows?.() ?? handle.getSnapshot();
}

function isSnapshot<T extends Record<string, unknown>>(
  value: Snapshot<Record<string, unknown>>
): value is Snapshot<T> {
  return value instanceof WatchRows || isRowRecords<T>(value);
}

function readSnapshot<T extends Record<string, unknown>>(
  key: string,
  handle: WatchSqlHandle,
  previous: Snapshot<T>
): Snapshot<T> {
  const next = snapshotOf(handle);
  if (next === previous) return previous;
  if (isSnapshot<T>(next)) return next;
  throw new TypeError(`watch snapshot for ${key} holds a non-row value`);
}

function createWatchSubscription<T extends Record<string, unknown>>(
  entries: Map<string, RegistryEntry>,
  open: OpenWatchSql,
  query: Sql<T>,
  onClose?: OnCloseWatchSql
): SqlWatchSubscription<T> {
  const key = watchQueryKey(query.sql, JSON.stringify(query.values));
  let cachedSnapshot: Snapshot<T> = [];
  let cachedHydrated = false;

  const syncCacheFromEntry = (): void => {
    const entry = entries.get(key);
    if (entry === undefined) return;
    cachedSnapshot = readSnapshot(key, entry.handle, cachedSnapshot);
    cachedHydrated = entry.handle.getHydrated();
  };

  return {
    getSnapshot: () => {
      syncCacheFromEntry();
      return cachedSnapshot instanceof WatchRows
        ? cachedSnapshot.array()
        : cachedSnapshot;
    },
    getRowPages: () => {
      syncCacheFromEntry();
      return cachedSnapshot instanceof WatchRows
        ? cachedSnapshot.pages
        : [cachedSnapshot];
    },
    getHydrated: () => {
      syncCacheFromEntry();
      return cachedHydrated;
    },
    subscribe: (listener) => {
      const entry = getOrCreateEntry(entries, open, query);
      entry.refCount += 1;
      syncCacheFromEntry();
      const wrapped = (): void => {
        syncCacheFromEntry();
        listener();
      };
      entry.listeners.add(wrapped);
      return () => {
        entry.listeners.delete(wrapped);
        entry.refCount -= 1;
        if (entry.refCount <= 0) {
          syncCacheFromEntry();
          onClose?.(key, query, entry.handle);
          entry.disposeHandleSub();
          entry.handle.close();
          entries.delete(key);
        }
      };
    },
  };
}

export function createSharedWatchRegistry(
  open: OpenWatchSql,
  onClose?: OnCloseWatchSql
): {
  watch<T extends Record<string, unknown>>(
    query: Sql<T>
  ): SqlWatchSubscription<T>;
} {
  const entries = new Map<string, RegistryEntry>();
  return {
    watch<T extends Record<string, unknown>>(
      query: Sql<T>
    ): SqlWatchSubscription<T> {
      return createWatchSubscription(entries, open, query, onClose);
    },
  };
}

type WarmSnapshotEntry = {
  readonly snapshot: Snapshot<Record<string, unknown>>;
  readonly dependencies: ReadonlySet<string>;
};

function tablesIntersect(
  dependencies: ReadonlySet<string>,
  changed: ReadonlySet<string>
): boolean {
  if (dependencies.size === 0) return true;
  for (const table of changed) {
    if (dependencies.has(table)) return true;
  }
  return false;
}

function rememberWarmSnapshot(
  warm: Map<string, WarmSnapshotEntry>,
  key: string,
  query: Sql<Record<string, unknown>>,
  handle: WatchSqlHandle
): void {
  if (!handle.isCurrent()) return;
  const dependencies = queryTableNames(query.sql);
  if (dependencies.size === 0) return;
  warm.delete(key);
  if (warm.size >= MAX_WARM_SNAPSHOTS) {
    const oldest = warm.keys().next().value;
    if (oldest !== undefined) warm.delete(oldest);
  }
  warm.set(key, { snapshot: snapshotOf(handle), dependencies });
  const check: Assert = hotAssert();
  check.ok(
    warm.size <= MAX_WARM_SNAPSHOTS,
    'Warm SQL watch cache exceeded bounded capacity',
    { size: warm.size, max: MAX_WARM_SNAPSHOTS }
  );
}

export function createSqlWatchRegistry(args: {
  readonly db: SqlClient;
  readonly bus: TableChangeBus;
  readonly timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  readonly scheduleNotify: ScheduleNotify | undefined;
}) {
  const warm = new Map<string, WarmSnapshotEntry>();
  args.bus.subscribe((changed) => {
    for (const [key, entry] of warm) {
      if (tablesIntersect(entry.dependencies, changed)) {
        warm.delete(key);
      }
    }
  });
  const registry = createSharedWatchRegistry(
    (query) => {
      const key = watchQueryKey(query.sql, JSON.stringify(query.values));
      const cached = warm.get(key);
      if (cached !== undefined) warm.delete(key);
      const handle = createSqlWatch({
        db: args.db,
        bus: args.bus,
        query,
        timers: args.timers,
        ...(cached === undefined ? {} : { initialSnapshot: cached.snapshot }),
        ...(args.scheduleNotify === undefined
          ? {}
          : { scheduleNotify: args.scheduleNotify }),
      });
      if (cached !== undefined) {
        const check: Assert = hotAssert();
        check.ok(
          handle.getHydrated(),
          'Warm SQL watch cache hit must hydrate synchronously'
        );
      }
      return handle;
    },
    (key, query, handle) => rememberWarmSnapshot(warm, key, query, handle)
  );
  return {
    watch: registry.watch,
    clearWarm: (): void => {
      warm.clear();
    },
  };
}
