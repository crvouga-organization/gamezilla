export type SyncConnectionState =
  | 'disconnected'
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'syncing';

export type SyncEngineStatus = {
  readonly connection: SyncConnectionState;
  readonly online: boolean;
  readonly hasSynced: boolean;
  readonly hasEverSynced: boolean;
  readonly lastSyncedAtMs: number | null;
  readonly lastError: string | null;
  readonly upgradeRequired: boolean;
  readonly serverAheadMs: number;
};

export function reachesServer(
  status: Pick<SyncEngineStatus, 'online' | 'connection'>
): boolean {
  return status.online && status.connection !== 'idle';
}

export const INITIAL_SYNC_STATUS: SyncEngineStatus = {
  connection: 'disconnected',
  online: true,
  hasSynced: false,
  hasEverSynced: false,
  lastSyncedAtMs: null,
  lastError: null,
  upgradeRequired: false,
  serverAheadMs: 0,
};

export type SyncStatusListener = (status: SyncEngineStatus) => void;

export type SyncStatusSubscription = {
  readonly getSnapshot: () => SyncEngineStatus;
  readonly subscribe: (listener: SyncStatusListener) => () => void;
};
