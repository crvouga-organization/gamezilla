import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-client/sync-status';

function unused(name: string): () => never {
  return () => {
    throw new Error(`${name} is not used by this test`);
  };
}

export function syncEngineDouble(
  overrides: Partial<SyncEngine> = {}
): SyncEngine {
  return {
    db: SqlClientImplEmulatesSqlite.open(),
    watch: unused('watch'),
    openQuery: unused('openQuery'),
    connect: async () => undefined,
    disconnect: async () => undefined,
    clearLocalData: async () => undefined,
    waitForFirstSync: async () => undefined,
    refreshQueries: async () => undefined,
    subscribeQuery: unused('subscribeQuery'),
    subscribeQueries: unused('subscribeQueries'),
    status: {
      getSnapshot: () => INITIAL_SYNC_STATUS,
      subscribe: () => () => undefined,
    },
    mutationOutcome: unused('mutationOutcome'),
    mutationFeedback: unused('mutationFeedback'),
    listRejections: async () => [],
    unheardRefusals: unused('unheardRefusals'),
    pendingMutationCount: async () => 0,
    wakeUploads: () => undefined,
    notifyLocalMutation: () => undefined,
    ensurePush: () => undefined,
    openOperation: unused('openOperation'),
    blobs: { put: unused('blobs.put') },
    cancelUnacceptedMutation: unused('cancelUnacceptedMutation'),
    registerMutationDrain: () => () => undefined,
    ...overrides,
  };
}

export function mutationClientDouble(
  overrides: Partial<MutationClient> = {}
): MutationClient {
  return {
    query: unused('query'),
    mutate: unused('mutate'),
    drain: async () => undefined,
    ...overrides,
  };
}
