import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { LiveLink } from '@platform/sync-engine-client/list-checks';
import type { MergeApplierDeps } from '@platform/sync-engine-client/merge';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';

export function unexpectedCall(): never {
  throw new Error('test double: this member was not expected to be called');
}

const settled = async (): Promise<void> => undefined;

export function emptySql(onRun: () => Promise<void> = settled): SqlClient {
  return {
    connect: unexpectedCall,
    disconnect: settled,
    query: async () => [],
    run: async () => {
      await onRun();
      return { changes: 1, lastInsertRowid: 0 };
    },
    transaction: unexpectedCall,
    prepare: unexpectedCall,
  };
}

export function mergeDepsDouble(db: SqlClient): MergeApplierDeps {
  return {
    db,
    registry: {},
    clientId: 'device',
    bus: { subscribe: () => () => undefined, emit: () => undefined },
    env: {
      actorId: 'actor',
      deviceId: 'device',
      accountId: null,
      isAnon: true,
      now: () => new Date(0),
      createId: unexpectedCall,
    },
  };
}

export function openLink(overrides: Partial<LiveLink> = {}): LiveLink {
  return {
    state: () => 'open',
    covers: () => true,
    canLook: () => false,
    look: async () => false,
    returnWithinMs: () => 0,
    ...overrides,
  };
}

export function syncEngineDouble(options: {
  readonly db?: SqlClient;
  readonly disconnect?: () => Promise<void>;
}): SyncEngine {
  return {
    db: options.db ?? emptySql(),
    watch: unexpectedCall,
    openQuery: unexpectedCall,
    connect: unexpectedCall,
    disconnect: options.disconnect ?? settled,
    clearLocalData: unexpectedCall,
    waitForFirstSync: unexpectedCall,
    refreshQueries: unexpectedCall,
    subscribeQuery: unexpectedCall,
    subscribeQueries: unexpectedCall,
    status: { getSnapshot: unexpectedCall, subscribe: unexpectedCall },
    mutationOutcome: unexpectedCall,
    mutationFeedback: unexpectedCall,
    openOperation: unexpectedCall,
    listRejections: unexpectedCall,
    unheardRefusals: unexpectedCall,
    pendingMutationCount: unexpectedCall,
    blobs: { put: unexpectedCall },
    cancelUnacceptedMutation: unexpectedCall,
    wakeUploads: unexpectedCall,
    ensurePush: unexpectedCall,
    registerMutationDrain: unexpectedCall,
  };
}
