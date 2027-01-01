import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { STAGED_BLOB_TABLES } from '@platform/sync-engine-snapshots-client/blob-progress';
import type { EngineBlobRuntime } from '@platform/sync-engine-snapshots-client/engine-blobs';
import { createEngineBlobs } from '@platform/sync-engine-snapshots-client/engine-blobs';
import type { LocalSyncStatusStore } from '@platform/sync-engine-snapshots-client/local-sync-status';
import type { QueryObservers } from '@platform/sync-engine-snapshots-client/query-observer';
import { createEngineObservers } from '@platform/sync-engine-snapshots-client/query-observer';
import { createRecoveryObservation } from '@platform/sync-engine-snapshots-client/recovery-observation';
import type { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { attachPushIfConfigured } from './attach-configured-push';
import type { ResolvedLocalSyncEngineOptions } from './framework-options';
import { warmMergeProgramReplay } from './merge-preparation';
import type { MutationUploadQueue } from './mutation-upload-queue';
import { invalidateOptimisticPeerCache } from './optimistic-peer-rows';
import { createSqlWatchRegistry } from './shared-watch-registry';
import type { SubscriptionRuntime } from './subscription-runtime';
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
  handlers: {
    readonly observe?: (online: boolean) => void;
    readonly backgrounded?: () => void;
    readonly foregrounded?: () => void;
  } = {}
): () => void {
  status.patch({ online: lifecycle?.isOnline() ?? true });
  return (
    lifecycle?.subscribe((event) => {
      if (event === 'background') handlers.backgrounded?.();
      if (event === 'foreground') handlers.foregrounded?.();
      if (event === 'online' || event === 'offline') {
        handlers.observe?.(event === 'online');
        status.patch({ online: event === 'online' });
      }
    }) ?? (() => undefined)
  );
}

type PushArgs = Parameters<typeof attachPushIfConfigured>;

export type UploadingState = PushArgs[0] & {
  readonly options: Pick<
    ResolvedLocalSyncEngineOptions,
    | 'uploadsHandedOver'
    | 'db'
    | 'getMutationEnv'
    | 'serverDemand'
    | 'push'
    | 'timers'
  >;
  readonly uploads: { enabled: boolean };
  liveSocketBackgrounded?: boolean;
  backgroundDetachTimer?: unknown;
  readonly uploadQueue: Pick<MutationUploadQueue, 'start' | 'wake'>;
  readonly blobs: Pick<EngineBlobRuntime, 'start' | 'wake'>;
  readonly reportError: (error: unknown) => void;
};

export function wantsLiveSocket(
  state: Pick<UploadingState, 'options' | 'liveSocketBackgrounded'>
): boolean {
  const demand = state.options.serverDemand;
  return (
    demand.hasAccount() &&
    demand.needsLiveSocket() &&
    state.liveSocketBackgrounded !== true
  );
}

export function startUploads(state: UploadingState): void {
  if (!state.uploads.enabled) return;
  state.uploadQueue.start();
  if (state.options.serverDemand.hasAccount()) state.blobs.start();
}

export function wakeUploads(
  state: Pick<UploadingState, 'uploadQueue' | 'blobs' | 'options'>
): void {
  state.uploadQueue.wake();
  state.blobs.wake();
  warmMergeProgramReplay(state.options.db, state.options.getMutationEnv());
}

export function expectLiveUpdates(state: UploadingState): boolean {
  const anotherTabOwns =
    !state.uploads.enabled && state.options.uploadsHandedOver !== undefined;
  if (anotherTabOwns || !wantsLiveSocket(state)) return false;
  if (state.options.push !== undefined) state.runtime.checks.expectLink();
  return true;
}

export async function attachLiveUpdates(
  state: UploadingState,
  getMergeDeps: PushArgs[1]
): Promise<void> {
  if (expectLiveUpdates(state))
    await attachPushIfConfigured(state, getMergeDeps);
}

export function registerMutationDrainFor(state: {
  readonly mutationDrains: Set<() => Promise<void>>;
}): (drain: () => Promise<void>) => () => void {
  return (drain) => {
    state.mutationDrains.add(drain);
    return () => {
      state.mutationDrains.delete(drain);
    };
  };
}

export function takeOverUploads(
  state: UploadingState,
  getMergeDeps: PushArgs[1]
): void {
  if (state.uploads.enabled) return;
  state.uploads.enabled = true;
  if (!state.connected) return;
  state.runtime.checks.reset();
  startUploads(state);
  wakeUploads(state);
  void attachLiveUpdates(state, getMergeDeps).catch(state.reportError);
}
