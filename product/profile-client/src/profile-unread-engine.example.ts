import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-client/sync-status';

function unused(): never {
  throw new Error('This profile story never calls the sync engine');
}

const done = async () => undefined;

export const UNREAD_PROFILES_ENGINE: SyncEngine = {
  db: {
    connect: done,
    disconnect: done,
    query: unused,
    run: unused,
    transaction: unused,
    prepare: unused,
  },
  watch: () => ({
    getSnapshot: () => [],
    getHydrated: () => false,
    subscribe: () => () => undefined,
  }),
  openQuery: unused,
  connect: done,
  disconnect: done,
  clearLocalData: done,
  waitForFirstSync: done,
  refreshQueries: done,
  subscribeQuery: unused,
  subscribeQueries: unused,
  status: {
    getSnapshot: () => INITIAL_SYNC_STATUS,
    subscribe: () => () => undefined,
  },
  mutationOutcome: unused,
  mutationFeedback: unused,
  listRejections: unused,
  unheardRefusals: unused,
  pendingMutationCount: unused,
  wakeUploads: () => undefined,
  notifyLocalMutation: () => undefined,
  ensurePush: () => undefined,
  openOperation: unused,
  blobs: { put: unused },
  cancelUnacceptedMutation: unused,
  registerMutationDrain: unused,
};
