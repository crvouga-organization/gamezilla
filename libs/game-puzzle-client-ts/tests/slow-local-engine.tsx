import { Database } from 'bun:sqlite';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type {
  SyncEngine,
  WatchSubscription,
} from '@pkgs/sync-engine-client-ts/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';
import { PUZZLE_NAMESPACE } from './puzzle-turn-games';
import { syncEngineDouble } from './sync-engine-double';

type Row = Record<string, unknown>;
type Binding = string | number | null;

function bindingOf(value: unknown): Binding {
  if (typeof value === 'string' || typeof value === 'number' || value === null)
    return value;
  const label =
    typeof value === 'boolean' ||
    typeof value === 'bigint' ||
    typeof value === 'symbol'
      ? String(value)
      : value === undefined
        ? 'undefined'
        : JSON.stringify(value);
  throw new Error(`unsupported query binding ${label}`);
}

function createTable(db: Database, name: string, rows: readonly Row[]): void {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  db.run(`CREATE TABLE ${name} (${columns.join(', ')})`);
  const placeholders = columns.map(() => '?').join(', ');
  const insert = `INSERT INTO ${name} (${columns.join(', ')}) VALUES (${placeholders})`;
  for (const row of rows) {
    db.run(
      insert,
      columns.map((column) => bindingOf(row[column] ?? null))
    );
  }
}

function readRows<T extends Record<string, unknown>>(
  db: Database,
  query: Sql<T>
): readonly T[] {
  return db.query<T, Binding[]>(query.sql).all(...query.values.map(bindingOf));
}

export function slowLocalEngine(
  tables: Readonly<Record<string, readonly Row[]>>,
  observe?: (
    query: Sql<Record<string, unknown>>,
    rows: readonly Record<string, unknown>[]
  ) => void
) {
  const db = new Database(':memory:');
  for (const [name, rows] of Object.entries(tables))
    createTable(db, name, rows);
  let hydrated = false;
  const listeners = new Set<() => void>();
  const subscribed: string[] = [];
  const engine: SyncEngine = {
    ...syncEngineDouble(),
    watch: <T extends Record<string, unknown>>(
      query: Sql<T>
    ): WatchSubscription<readonly T[]> => ({
      getSnapshot: () => {
        if (!hydrated) return [];
        const rows = readRows(db, query);
        observe?.(query, rows);
        return rows;
      },
      getHydrated: () => hydrated,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    }),
    subscribeQueries: (queries) => {
      subscribed.push(...queries.map((query) => query.name));
      return { unsubscribe: () => undefined, ready: Promise.resolve(true) };
    },
    status: {
      getSnapshot: () => INITIAL_SYNC_STATUS,
      subscribe: () => () => undefined,
    },
  };
  return {
    Provider: (props: { readonly children: JSX.Element }): JSX.Element => (
      <SyncEngineProvider value={engine}>{props.children}</SyncEngineProvider>
    ),
    subscribed: (): readonly string[] => subscribed,
    answer: (): void => {
      hydrated = true;
      for (const listener of listeners) listener();
      flush();
    },
  };
}

function emptyPuzzleDatabase(): Database {
  const db = new Database(':memory:');
  db.run(
    'CREATE TABLE chess_puzzles (id, rating, popularity, nb_plays, themes, namespace, deleted_at)'
  );
  db.run(
    'CREATE TABLE chess_puzzle_interactions (puzzle_id, owner_id, "at", activity_order, kind, deleted_at)'
  );
  for (const table of ['chess_puzzle_profiles', 'chess_puzzle_rating_events'])
    db.run(
      `CREATE TABLE ${table} (id, owner_id, puzzle_id, rating, rating_deviation, deleted_at)`
    );
  return db;
}

export function arrivingPoolEngine() {
  const db = emptyPuzzleDatabase();
  const reads = new Set<() => void>();
  const unread = new Set<() => void>();
  const engine: SyncEngine = {
    ...syncEngineDouble(),
    watch: <T extends Record<string, unknown>>(
      query: Sql<T>
    ): WatchSubscription<readonly T[]> => {
      let rows: readonly T[] | undefined;
      const listeners = new Set<() => void>();
      const read = (): void => {
        rows = readRows(db, query);
        for (const listener of listeners) listener();
      };
      reads.add(read);
      unread.add(read);
      return {
        getSnapshot: () => rows ?? [],
        getHydrated: () => rows !== undefined,
        subscribe: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
    },
    status: {
      getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, online: true }),
      subscribe: () => () => undefined,
    },
  };
  return {
    Provider: (props: { readonly children: JSX.Element }): JSX.Element => (
      <SyncEngineProvider value={engine}>{props.children}</SyncEngineProvider>
    ),
    arrive: (): void => {
      db.run(
        `INSERT INTO chess_puzzles VALUES ('${PUZZLE_NAMESPACE}p1', 1500, 100, 1000, '[]', '', NULL)`
      );
      for (const read of reads) unread.add(read);
    },
    answer: (): void => {
      for (const read of unread) {
        unread.delete(read);
        read();
        flush();
      }
    },
  };
}
