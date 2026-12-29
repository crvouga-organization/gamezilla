import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { isServerMutation } from '@platform/sync-engine-shared/mutations-types';
import type { EngineBlobRuntime } from '@platform/sync-engine-snapshots-client/engine-blobs';
import {
  createEngineBlobs,
  STAGED_BLOB_TABLES,
} from '@platform/sync-engine-snapshots-client/engine-blobs';
import type { QueryObservers } from '@platform/sync-engine-snapshots-client/query-observer';
import { createEngineObservers } from '@platform/sync-engine-snapshots-client/query-observer';
import { attachPushIfConfigured } from './attach-configured-push';
import {
  type ResolvedLocalSyncEngineOptions,
  resolveMutationRegistry,
} from './framework-options';
import type { LocalSyncStatusStore } from './local-sync-status';
import { warmMergeProgramReplay } from './merge-preparation';
import type { MutationUploadQueue } from './mutation-upload-queue';
import {
  invalidateOptimisticPeerCache,
  readTablesAtRisk,
} from './optimistic-peer-rows';
import { createRecoveryObservation } from './recovery-observation';
import { createSqlWatchRegistry } from './shared-watch-registry';
import type { SubscriptionRuntime } from './subscription-runtime';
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

export function recoveryFor(
  options: ResolvedLocalSyncEngineOptions,
  uploads: { readonly enabled: boolean }
) {
  return createRecoveryObservation(options.db, options.getClientId, {
    timers: options.timers,
    uploadsLocally: () => uploads.enabled,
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

export async function tablesAtRisk(
  options: ResolvedLocalSyncEngineOptions,
  mutationIds: readonly string[]
): Promise<ReadonlySet<string> | null> {
  const registry = await resolveMutationRegistry(options.mutationRegistry);
  return readTablesAtRisk(options.db, mutationIds, (name) => {
    const mutation = registry[name];
    if (mutation === undefined) return false;
    return mutation.startedByApp === true || isServerMutation(mutation);
  });
}

type PushArgs = Parameters<typeof attachPushIfConfigured>;

export type UploadingState = PushArgs[0] & {
  readonly options: Pick<
    ResolvedLocalSyncEngineOptions,
    'uploadsHandedOver' | 'db' | 'getMutationEnv'
  >;
  readonly uploads: { enabled: boolean };
  readonly uploadQueue: Pick<MutationUploadQueue, 'start' | 'wake'>;
  readonly blobs: Pick<EngineBlobRuntime, 'start' | 'wake'>;
  readonly reportError: (error: unknown) => void;
};

export function startUploads(state: UploadingState): void {
  if (!state.uploads.enabled) return;
  state.uploadQueue.start();
  state.blobs.start();
}

export function wakeUploads(
  state: Pick<UploadingState, 'uploadQueue' | 'blobs' | 'options'>
): void {
  state.uploadQueue.wake();
  state.blobs.wake();
  warmMergeProgramReplay(state.options.db, state.options.getMutationEnv());
}

export async function attachLiveUpdates(
  state: UploadingState,
  getMergeDeps: PushArgs[1]
): Promise<void> {
  const anotherTabOwns =
    !state.uploads.enabled && state.options.uploadsHandedOver !== undefined;
  if (anotherTabOwns) return;
  await attachPushIfConfigured(state, getMergeDeps);
}

export function takeOverUploads(
  state: UploadingState,
  getMergeDeps: PushArgs[1]
): void {
  if (state.uploads.enabled) return;
  state.uploads.enabled = true;
  if (!state.connected) return;
  startUploads(state);
  wakeUploads(state);
  void attachLiveUpdates(state, getMergeDeps).catch(state.reportError);
}
