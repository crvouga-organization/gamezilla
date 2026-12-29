import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { Sql } from '@platform/sql-shared/sql';
import type { OperationOutcome } from '@platform/sync-engine-results-shared/operation-outcome';
import { canonicalJson } from '@platform/sync-engine-shared/canonical';
import type {
  AnyServerMutation,
  MutationResult,
} from '@platform/sync-engine-shared/mutations-types';
import type {
  ObservableQuery,
  QueryParams,
  QueryValue,
} from '@platform/sync-engine-shared/queries-types';
import type { OperationSelection } from '@platform/sync-engine-snapshots-client/operation-observer';
import type { QueryState } from '@platform/sync-engine-snapshots-client/query-state';
import {
  connectRead,
  observeQueryRead,
  observeScreenQuery,
  resolveScreenQueryOpening,
  ScreenQueryOpening,
} from '@platform/sync-engine-snapshots-client/screen-query-opening';
import { watchKey } from '@platform/sync-engine-snapshots-client/sql-watch';
import { flattenPages } from '@platform/sync-engine-snapshots-client/sql-watch-rows';
import {
  type Accessor,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
  useContext,
} from 'solid-js';
import { useSyncEngineInstance } from './sync-engine-context';
import type { SqlWatchSubscription } from './sync-engine-port';

export type QueryResult<T> = {
  readonly rows: Accessor<readonly T[]>;
  readonly isLoading: Accessor<boolean>;
};

function createSqlQuery<T extends Record<string, unknown>, V>(
  query: Accessor<Sql<T>>,
  read: (watch: SqlWatchSubscription<T>) => V
): { rows: Accessor<V>; isLoading: Accessor<boolean> } {
  const engine = useSyncEngineInstance();
  const timers = resolveScreenQueryOpening(useContext(ScreenQueryOpening));
  const key = createMemo(() => watchKey(query()));
  const watch = createMemo(() => {
    key();
    const sub = untrack(() => engine.watch(query()));
    const changes = observeQueryRead(sub.subscribe, sub.getHydrated, timers);
    return { sub, changes };
  });
  const rows = createMemo(() => {
    const current = watch();
    current.changes();
    return read(current.sub);
  });
  const hydrated = createMemo(() => {
    const current = watch();
    current.changes();
    return current.sub.getHydrated();
  });

  const isLoading = createMemo(() => !hydrated());

  return { rows, isLoading };
}

export function createMappedQuery<
  T extends Record<string, unknown>,
  U extends object,
>(query: Accessor<Sql<T>>, project: (row: T) => U) {
  const items = new WeakMap<T, U>();
  const pages = new WeakMap<readonly T[], readonly U[]>();
  const mapRow = (row: T) => {
    const cached = items.get(row);
    if (cached !== undefined) return cached;
    const item = project(row);
    items.set(row, item);
    return item;
  };
  const mapPage = (page: readonly T[]) => {
    const cached = pages.get(page);
    if (cached !== undefined) return cached;
    const mapped = page.map(mapRow);
    pages.set(page, mapped);
    return mapped;
  };
  const { rows: source, isLoading } = createSqlQuery(
    query,
    (sub) => sub.getRowPages?.() ?? [sub.getSnapshot()]
  );
  let latest:
    | {
        source: readonly (readonly T[])[];
        pages: readonly (readonly U[])[];
        flat?: readonly U[];
      }
    | undefined;
  const mapped = () => {
    const current = source();
    if (latest === undefined || current !== latest.source)
      latest = { source: current, pages: current.map(mapPage) };
    return latest;
  };
  const rows = () => {
    const snapshot = mapped();
    return (snapshot.flat ??= flattenPages(snapshot.pages));
  };
  return {
    rows,
    some: (test: (row: U) => boolean) =>
      mapped().pages.some((page) => page.some(test)),
    isLoading,
  };
}

function createDefinedQuery<D extends ObservableQuery>(
  def: D,
  params: Accessor<QueryParams<D>>
): Accessor<QueryState<QueryValue<D>>> {
  const engine = useSyncEngineInstance();
  const timers = resolveScreenQueryOpening(useContext(ScreenQueryOpening));
  const key = createMemo(() => canonicalJson(params()));
  const watch = createMemo(() => {
    key();
    return observeScreenQuery<QueryState<QueryValue<D>>>(
      (activity) => {
        const sub = untrack(() => engine.openQuery(def, params()));
        const changes = connectRead(
          sub.subscribe,
          () => sub.getSnapshot().availability !== 'reading',
          timers,
          {
            refresh: activity?.refresh,
            immediate: () => {
              const state = sub.getSnapshot();
              return (
                state.availability !== 'available' || state.pendingWrites > 0
              );
            },
          }
        );
        return () => {
          changes();
          return sub.getSnapshot();
        };
      },
      () => ({ availability: 'reading' })
    );
  });
  return createMemo(() => watch()());
}

export function createQuery<T extends Record<string, unknown>>(
  query: Accessor<Sql<T>>
): QueryResult<T>;
export function createQuery<D extends ObservableQuery>(
  def: D,
  params: Accessor<QueryParams<D>>
): Accessor<QueryState<QueryValue<D>>>;
export function createQuery(
  first: Accessor<Sql<Record<string, unknown>>> | ObservableQuery,
  params?: Accessor<QueryParams<ObservableQuery>>
): unknown {
  if (params === undefined && typeof first === 'function')
    return createSqlQuery(first, (sub) => sub.getSnapshot());
  if (typeof first === 'function')
    assert.fail(
      'createQuery takes a definition with params, not a query accessor',
      {
        hasParams: params !== undefined,
      }
    );
  return createDefinedQuery(first, present(params, 'query params'));
}

export function useMutationOutcome<D extends AnyServerMutation>(
  def: D,
  selection?: Accessor<OperationSelection>
): Accessor<OperationOutcome<MutationResult<D>> | null | undefined> {
  const engine = useSyncEngineInstance();
  const watch = createMemo(() => {
    const chosen = selection?.() ?? {};
    const sub = untrack(() => engine.openOperation(def, chosen));
    const [changes, setChanges] = createSignal(0);
    onCleanup(sub.subscribe(() => setChanges((count) => count + 1)));
    return { sub, changes };
  });
  return createMemo(() => {
    const current = watch();
    current.changes();
    return current.sub.getSnapshot();
  });
}

type Pages = readonly (readonly string[])[];

export function createIdPages(ids: Accessor<readonly string[]>, size: number) {
  return createMemo<Pages>((previous) => batches(ids(), size, previous), {
    equals: (a, b) =>
      a.length === b.length && a.every((page, i) => page === b[i]),
  });
}

function batches(
  ids: readonly string[],
  size: number,
  previous: Pages = []
): Pages {
  assert.positiveInteger(size, 'ID page size must be a positive integer');
  const missing = new Set(ids);
  missing.delete('');
  const pages: Pages[number][] = [];
  for (const page of previous) {
    if (page.length !== size || !page.every((id) => missing.has(id))) continue;
    pages.push(page);
    for (const id of page) missing.delete(id);
  }
  const added = [...missing].sort();
  const count = Math.ceil(added.length / size);
  for (let i = 0; i < count; i++) {
    const offset = i * size;
    const page = added.slice(offset, offset + size);
    const last = previous.at(-1);
    pages.push(
      last?.length === page.length && page.every((id, j) => id === last[j])
        ? last
        : page
    );
  }
  return pages;
}
