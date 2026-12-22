import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import type { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { SyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';
import type { JSX } from '@solidjs/web';

function unusedMember(): never {
  throw new Error('sync engine member is not used by this test');
}

type PendingDb = SyncEngine['db'];

function unusedDb(): PendingDb {
  const client: PendingDb = {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: async () => [],
    run: async () => ({ changes: 1, lastInsertRowid: 0 }),
    transaction: (body) => body(client),
    prepare: unusedMember,
  };
  return client;
}

function pendingSyncEngine(serverAheadMs: number): SyncEngine {
  const status = { ...INITIAL_SYNC_STATUS, serverAheadMs };
  return {
    db: unusedDb(),
    watch: () => ({
      getSnapshot: () => [],
      getHydrated: () => true,
      subscribe: () => () => undefined,
    }),
    openQuery: unusedMember,
    connect: async () => undefined,
    disconnect: async () => undefined,
    clearLocalData: async () => undefined,
    waitForFirstSync: async () => undefined,
    refreshQueries: async () => undefined,
    subscribeQuery: unusedMember,
    subscribeQueries: unusedMember,
    status: {
      getSnapshot: () => status,
      subscribe: () => () => undefined,
    },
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
  };
}

export function SyncedClock(props: {
  readonly time: Pick<
    ReturnType<typeof createHarnessClock>,
    'clock' | 'timers'
  >;
  readonly serverAheadMs?: number;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <SyncEngineProvider value={pendingSyncEngine(props.serverAheadMs ?? 0)}>
      <ClockProvider clock={props.time.clock} timers={props.time.timers}>
        {props.children}
      </ClockProvider>
    </SyncEngineProvider>
  );
}
