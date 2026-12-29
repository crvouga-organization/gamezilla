import type { Sql } from '@platform/sql-shared/sql';
import type {
  SyncEngine,
  WatchSubscription,
} from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-client/sync-status';

function unusedMember(): never {
  throw new Error('sync engine member is not used by this test');
}

type Db = SyncEngine['db'];

function unusedDb(): Db {
  const client: Db = {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: async () => [],
    run: async () => ({ changes: 1, lastInsertRowid: 0 }),
    transaction: (body) => body(client),
    prepare: unusedMember,
  };
  return client;
}

export type Row = Record<string, unknown>;

function fakeSyncEngine(overrides: Partial<SyncEngine>): SyncEngine {
  return {
    db: unusedDb(),
    watch: unusedMember,
    openQuery: unusedMember,
    connect: async () => undefined,
    disconnect: async () => undefined,
    clearLocalData: async () => undefined,
    waitForFirstSync: async () => undefined,
    refreshQueries: async () => undefined,
    subscribeQuery: unusedMember,
    subscribeQueries: unusedMember,
    status: { getSnapshot: unusedMember, subscribe: unusedMember },
    mutationOutcome: unusedMember,
    mutationFeedback: unusedMember,
    listRejections: unusedMember,
    unheardRefusals: unusedMember,
    pendingMutationCount: unusedMember,
    wakeUploads: () => undefined,
    notifyLocalMutation: () => undefined,
    ensurePush: () => undefined,
    openOperation: unusedMember,
    blobs: { put: unusedMember },
    cancelUnacceptedMutation: unusedMember,
    registerMutationDrain: unusedMember,
    ...overrides,
  };
}

export function fakeRowEngine(
  watch: (query: Sql<Row>) => WatchSubscription<readonly Row[]>,
  overrides: Partial<SyncEngine>
): SyncEngine {
  return Object.assign(fakeSyncEngine(overrides), { watch });
}

export function lateRowEngine(rows: readonly Row[]) {
  let hydrated = false;
  let asked = false;
  const listeners = new Set<() => void>();
  const engine = fakeRowEngine(
    (query) => {
      const disabled = query.sql.includes('WHERE false');
      if (!disabled) asked = true;
      return {
        getSnapshot: () => (disabled || !hydrated ? [] : rows),
        getHydrated: () => disabled || hydrated,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
    },
    {
      status: {
        getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, hasEverSynced: true }),
        subscribe: () => () => undefined,
      },
    }
  );
  return {
    engine,
    asked: () => asked,
    answer: () => {
      hydrated = true;
      for (const listener of listeners) listener();
    },
  };
}
