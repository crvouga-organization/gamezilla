import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { AppLifecycle } from '@pkgs/sync-engine-shared-ts/app-lifecycle';
import { isSqliteClosedError } from '@pkgs/sync-engine-shared-ts/is-pubsub-closed-error';
import type { EngineBlobRuntime } from '@pkgs/sync-engine-snapshots-client-ts/engine-blobs';
import {
  createEngineBlobs,
  STAGED_BLOB_TABLES,
} from '@pkgs/sync-engine-snapshots-client-ts/engine-blobs';
import type { QueryObservers } from '@pkgs/sync-engine-snapshots-client-ts/query-observer';
import { createEngineObservers } from '@pkgs/sync-engine-snapshots-client-ts/query-observer';
import { withdrawPendingMutations } from './cancel-unaccepted-mutation';
import type { ResolvedLocalSyncEngineOptions } from './framework-options';
import { clearLocalCache } from './local-schema-migrate';
import type { LocalSyncStatusStore } from './local-sync-status';
import type { MutationUploadQueue } from './mutation-upload-queue';
import { invalidateOptimisticPeerCache } from './optimistic-peer-rows';
import { createRecoveryObservation } from './recovery-observation';
import { createSqlWatchRegistry } from './shared-watch-registry';
import type { SubscriptionRuntime } from './subscription-runtime';
import type { ClearLocalDataReason } from './sync-engine-port';
import type { createTableChangeBus } from './table-change-bus';
import { relayExternalDbChanges } from './table-change-sql-client';

type TableBus = ReturnType<typeof createTableChangeBus>;

export type ServiceErrorSink = (error: unknown) => void;

export function createReadServices(
  options: ResolvedLocalSyncEngineOptions,
  deps: {
    readonly bus: TableBus;
    readonly appDb: SqlClient;
    readonly status: LocalSyncStatusStore;
    readonly runtime: SubscriptionRuntime;
    readonly onError: ServiceErrorSink;
  }
) {
  const watches = createSqlWatchRegistry({
    db: deps.appDb,
    bus: deps.bus,
    timers: options.timers,
    scheduleNotify: options.scheduleNotify,
  });
  const observers: QueryObservers = createEngineObservers({
    db: options.db,
    runtime: deps.runtime,
    watch: (query) => watches.watch(query),
    status: deps.status.status,
    now: options.now,
    timers: options.timers,
    actorId: () => options.getMutationEnv().actorId,
    onError: deps.onError,
  });
  return { watches, observers };
}

export function createBlobServices(
  options: ResolvedLocalSyncEngineOptions,
  deps: {
    readonly bus: TableBus;
    readonly uploadQueue: MutationUploadQueue;
    readonly onError: ServiceErrorSink;
  }
): EngineBlobRuntime {
  return createEngineBlobs({
    ...options,
    transport: options.blobs,
    bus: deps.bus,
    uploadQueue: deps.uploadQueue,
    onError: deps.onError,
  });
}

export function relayCacheChanges(
  options: ResolvedLocalSyncEngineOptions,
  bus: TableBus
): (() => void) | null {
  return relayExternalDbChanges({
    subscribe: options.subscribeExternalDbChanged,
    bus,
    tables: [
      ...options.localSchema.cacheTableNames,
      'sync_engine_mutations',
      'sync_engine_scope_meta',
      'sync_engine_write_rejections',
      ...STAGED_BLOB_TABLES,
    ],
    onChange: () => invalidateOptimisticPeerCache(options.db),
  });
}

type StoredEngine = {
  readonly options: ResolvedLocalSyncEngineOptions;
  readonly blobs: Pick<EngineBlobRuntime, 'release'>;
};

async function withdrawUploads(engine: StoredEngine): Promise<void> {
  const { db, getClientId, now } = engine.options;
  const at = new Date(now()).toISOString();
  await engine.blobs.release(
    await withdrawPendingMutations(db, getClientId(), at)
  );
}

export async function emptyLocalCache(
  engine: StoredEngine,
  reason: ClearLocalDataReason
): Promise<boolean> {
  const { db, localSchema } = engine.options;
  try {
    if (reason === 'signed-out') await withdrawUploads(engine);
    await clearLocalCache(db, localSchema);
    return true;
  } catch (error) {
    if (isSqliteClosedError(error)) return false;
    throw error;
  }
}

export function recoveryFor(options: ResolvedLocalSyncEngineOptions) {
  return createRecoveryObservation(options.db, options.getClientId, {
    timers: options.timers,
    uploadsLocally: options.enableMutationUpload !== false,
  });
}

export function bindSyncConnectivity(
  lifecycle: AppLifecycle | undefined,
  status: LocalSyncStatusStore,
  observe?: (online: boolean) => void,
  backgrounded?: () => void
): () => void {
  status.patch({ online: lifecycle?.isOnline() ?? true });
  return (
    lifecycle?.subscribe((event) => {
      if (event === 'background') backgrounded?.();
      if (event === 'online' || event === 'offline') {
        observe?.(event === 'online');
        status.patch({ online: event === 'online' });
      }
    }) ?? (() => undefined)
  );
}
