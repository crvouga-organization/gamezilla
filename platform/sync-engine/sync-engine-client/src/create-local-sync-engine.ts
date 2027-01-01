import { assert } from '@platform/assert-shared/singleton';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import type { EngineBlobRuntime } from '@platform/sync-engine-snapshots-client/engine-blobs';
import { raceUntilAborted } from '@platform/sync-engine-snapshots-client/race-until-aborted';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import {
  loadMutationModules,
  type ResolvedLocalSyncEngineOptions,
  withFrameworkOptions,
} from './framework-options';
import {
  attachLiveUpdates,
  bindSyncConnectivity,
  createBlobServices,
  createReadServices,
  expectLiveUpdates,
  recoveryFor,
  registerMutationDrainFor,
  relayCacheChanges,
  type ServiceErrorSink,
  wantsLiveSocket,
} from './local-sync-engine-services';
import { openOperationsOf, writeOutcomeReads } from './write-outcome-reads';
import '@platform/sync-engine-shared/tiger-invariants';
import type { OwnSave } from '@platform/sync-engine-snapshots-client/list-positions';
import type { LocalSyncStatusStore } from '@platform/sync-engine-snapshots-client/local-sync-status';
import { createLocalSyncStatusStore } from '@platform/sync-engine-snapshots-client/local-sync-status';
import type { QueryObservers } from '@platform/sync-engine-snapshots-client/query-observer';
import {
  bindRecoveryScopes,
  type createRecoveryObservation,
} from '@platform/sync-engine-snapshots-client/recovery-observation';
import { detachPush } from './attach-configured-push';
import { mutationCanceller } from './cancel-unaccepted-mutation';
import {
  initializeLocalSchema,
  mergeDeps,
  prepareLocalClear,
  replayAfterClear,
} from './local-database';
import { reapplyPendingAfterWipe } from './merge';
import { mutationTraits } from './mutation-traits';
import { MutationUploadQueue } from './mutation-upload-queue';
import { createOnlineOnlyRefusal } from './online-only-refusal';
import { invalidateOptimisticPeerCache } from './optimistic-peer-rows';
import {
  cancelBackgroundDetach,
  createEngineConnectivityHandlers,
  ensurePushFor,
  reachServerWhenNeeded,
  startUploads,
  takeOverUploads,
  wakeUploads,
} from './reach-server';
import { stopMergePreparation } from './result-merge';
import { fenceSave } from './save-fence';
import type { createSqlWatchRegistry } from './shared-watch-registry';
import { createPositionKeeper, type PositionKeeper } from './stored-positions';
import { createSubscribeQueries } from './subscribe-queries';
import type { QuerySubscription } from './subscription-runtime';
import { SubscriptionRuntime } from './subscription-runtime';
import { seedLastSyncedAt } from './subscription-runtime-sweep';
import type {
  ClearLocalDataOptions,
  CreateLocalSyncEngineOptions,
  SyncEngine,
} from './sync-engine-port';
import { SyncApiAuthError } from './sync-http-client';
import {
  createSyncReachability,
  type SyncReachability,
} from './sync-reachability';
import { createTableChangeSqlClient } from './table-change-sql-client';
import { hearingServerTime, interruptedOnFailure } from './transport-listeners';

type LocalEngineState = {
  readonly options: ResolvedLocalSyncEngineOptions;
  readonly bus: ReturnType<typeof createTableChangeBus>;
  readonly appDb: SqlClient;
  readonly status: LocalSyncStatusStore;
  readonly reachability: SyncReachability;
  readonly recovery: ReturnType<typeof createRecoveryObservation>;
  readonly runtime: SubscriptionRuntime;
  readonly uploadQueue: MutationUploadQueue;
  readonly blobs: EngineBlobRuntime;
  readonly uploads: { enabled: boolean };
  readonly watches: ReturnType<typeof createSqlWatchRegistry>;
  readonly observers: QueryObservers;
  readonly sessionHandles: readonly QuerySubscription[];
  readonly canAttachPush: () => boolean;
  connected: boolean;
  liveSocketBackgrounded: boolean;
  backgroundDetachTimer: unknown;
  disconnectGeneration: number;
  revokePromise: Promise<void> | null;
  disposePush: (() => void) | null;
  refreshTopics: (() => void) | null;
  settleEchoes: ((saved: OwnSave) => Promise<void>) | null;
  disposeExternalDbChanged: (() => void) | null;
  disposeConnectivity: (() => void) | null;
  pushPubSub: PubSub | null;
  readonly mutationDrains: Set<() => Promise<void>>;
  readonly keeper: PositionKeeper;
  readonly reportError: (error: unknown) => void;
};

type LocalEngineStateRef = { current: LocalEngineState | null };

function readState(ref: LocalEngineStateRef): LocalEngineState {
  assert.defined(ref.current, 'Local sync engine not initialized');
  return ref.current;
}

function handleError(state: LocalEngineState, error: unknown): void {
  if (state.options.isAuthRevoked(error)) {
    state.revokePromise ??= revokeDatabase(state)
      .catch((revokeError: unknown) => state.reportError(revokeError))
      .finally(() => {
        state.revokePromise = null;
      });
    void state.revokePromise;
    return;
  }
  if (error instanceof SyncApiAuthError && error.reason === 'expired') {
    return;
  }
  state.reachability.failed(error);
}

function engineError(ref: LocalEngineStateRef) {
  return (error: unknown) => handleError(readState(ref), error);
}

function createUploadQueue(
  options: ResolvedLocalSyncEngineOptions,
  bus: ReturnType<typeof createTableChangeBus>,
  stateRef: LocalEngineStateRef
): MutationUploadQueue {
  const queue = new MutationUploadQueue({
    db: options.db,
    bus,
    clientId: options.getClientId,
    postBatch: interruptedOnFailure(options.postMutations, {
      isOnline: () => options.lifecycle?.isOnline() ?? true,
      markInterrupted: (ids) => readState(stateRef).blobs.markInterrupted(ids),
    }),
    lifecycle: options.lifecycle,
    onAckFence: (mutationIds, change) =>
      fenceSave(readState(stateRef), mutationIds, change),
    serverDemand: options.serverDemand,
    ...mutationTraits(options.mutationRegistry),
    onRejected: () => readState(stateRef).runtime.wakeAfterRefusal(),
    onAnswered: () => readState(stateRef).reachability.answered(),
    onCommitted: (ids, requiresRepair) => {
      const state = readState(stateRef);
      if (requiresRepair) invalidateOptimisticPeerCache(options.db);
      state.recovery.acknowledged(ids, requiresRepair);
      state.blobs
        .release(ids)
        .catch((error: unknown) => handleError(state, error));
    },
    onError: (error) => handleError(readState(stateRef), error),
    timers: options.timers,
    now: options.now,
    random: options.random,
    waitUntilAvailable: options.waitUntilAvailable,
  });
  bus.subscribe((tables) => {
    if (tables.has('sync_engine_mutations')) queue.wake();
  });
  return queue;
}

function createRuntime(
  options: ResolvedLocalSyncEngineOptions,
  stateRef: LocalEngineStateRef,
  reachability: SyncReachability
): SubscriptionRuntime {
  const registry = options.queryRegistry ?? options.push?.queryRegistry;
  return new SubscriptionRuntime({
    onSweepStarted: (scopes) => {
      const state = readState(stateRef);
      if (reachability.away()) state.recovery.attempt(activeScopes(state));
      state.recovery.scopesStarted(scopes);
    },
    onScopeSettled: (scope) => readState(stateRef).recovery.scopeSettled(scope),
    onPositionsChanged: () => readState(stateRef).keeper.changed(),
    db: options.db,
    postQueries: options.postQueries,
    queryRegistry: registry,
    lifecycle: options.lifecycle,
    untilReachable: (signal) =>
      reachability.away() ? options.waitUntilAvailable?.(signal) : undefined,
    timers: options.timers,
    now: options.now,
    random: options.random,
    reconcileIntervalMs: options.reconcileIntervalMs,
    getMergeDeps: () => mergeDeps(readState(stateRef)),
    onError: (error) => handleError(readState(stateRef), error),
    onSynced: reachability.synced,
    actorId: () => options.getMutationEnv().actorId,
    retention: options.retention,
    serverDemand: options.serverDemand,
    expectsLink: () =>
      stateRef.current === null || wantsLiveSocket(stateRef.current),
    releasedAnswers: options.releasedAnswers,
  });
}

function openReachability(
  options: ResolvedLocalSyncEngineOptions,
  bus: LocalEngineState['bus'],
  stateRef: LocalEngineStateRef,
  status: LocalSyncStatusStore
): SyncReachability {
  const online = (): boolean => options.lifecycle?.isOnline() ?? true;
  const reachability = createSyncReachability({
    status,
    isOnline: online,
    now: options.now,
    timers: options.timers,
    found: () => catchUpAfterOutage(readState(stateRef)),
    ...createOnlineOnlyRefusal(options, bus, engineError(stateRef)),
  });
  status.patch({ online: online() });
  return reachability;
}

function activeScopes(state: LocalEngineState): readonly string[] {
  return state.runtime.listActive().map((entry) => entry.scope);
}

function catchUpAfterOutage(state: LocalEngineState): void {
  void state.uploadQueue.shareWaiting();
  if (!state.recovery.found()) startRecovery(state);
  state.runtime.checks.check('all');
}

function startRecovery(state: LocalEngineState): void {
  if (!(state.options.lifecycle?.isForeground() ?? true)) return;
  state.recovery.start(activeScopes(state));
}

function keeperFor(
  options: ResolvedLocalSyncEngineOptions,
  runtime: SubscriptionRuntime,
  uploads: LocalEngineState['uploads'],
  onError: ServiceErrorSink
): LocalEngineState['keeper'] {
  return createPositionKeeper({
    db: options.db,
    timers: options.timers,
    checks: () => runtime.checks,
    keepsThem: () => uploads.enabled,
    onError,
  });
}

function createState(
  options: ResolvedLocalSyncEngineOptions,
  bus: LocalEngineState['bus'],
  status: LocalSyncStatusStore
): LocalEngineState {
  const appDb = createTableChangeSqlClient(options.db, bus);
  const stateRef: LocalEngineStateRef = { current: null };
  const reachability = openReachability(options, bus, stateRef, status);
  const runtime = createRuntime(options, stateRef, reachability);
  const onError: ServiceErrorSink = engineError(stateRef);
  const { watches, observers } = createReadServices(options, {
    bus,
    appDb,
    status,
    runtime,
    onError,
  });
  const sessionHandles = options.sessionQueries.map((spec) =>
    runtime.subscribe({ ...spec, settleOnNetworkError: true })
  );
  const uploadQueue = createUploadQueue(options, bus, stateRef);
  const blobs = createBlobServices(options, { bus, uploadQueue, onError });
  const uploads = { enabled: options.enableMutationUpload !== false };
  const state: LocalEngineState = {
    options,
    bus,
    appDb,
    mutationDrains: new Set(),
    status,
    reachability,
    recovery: recoveryFor(options, uploads),
    uploads,
    runtime,
    uploadQueue,
    blobs,
    watches,
    observers,
    sessionHandles,
    connected: false,
    liveSocketBackgrounded: false,
    backgroundDetachTimer: null,
    disconnectGeneration: 0,
    canAttachPush: () => expectLiveUpdates(state),
    revokePromise: null,
    disposePush: null,
    refreshTopics: null,
    settleEchoes: null,
    pushPubSub: null,
    disposeExternalDbChanged: relayCacheChanges(options, bus),
    disposeConnectivity: null,
    keeper: keeperFor(options, runtime, uploads, onError),
    reportError: (error) => handleError(state, error),
  };
  stateRef.current = state;
  bindRecoveryScopes(state.runtime, state.recovery);
  void options.uploadsHandedOver?.then(() =>
    takeOverUploads(state, () => mergeDeps(state))
  );
  return state;
}

async function connectState(
  state: LocalEngineState,
  clear?: ReturnType<typeof prepareLocalClear>
): Promise<void> {
  const generation = state.disconnectGeneration;
  const superseded = () =>
    !state.connected || generation !== state.disconnectGeneration;
  state.disposeConnectivity ??= bindSyncConnectivity(
    state.options.lifecycle,
    state.status,
    createEngineConnectivityHandlers(state, {
      observeOnline: (online) =>
        online ? startRecovery(state) : state.recovery.cancel(),
      onBackground: () => {
        state.recovery.discard();
        void state.keeper.save();
      },
      getMergeDeps: () => mergeDeps(state),
    })
  );
  if (state.connected) {
    wakeUploads(state);
    state.refreshTopics?.();
    void state.runtime.wakeChangedAndDrain().catch(state.reportError);
    return;
  }
  if (
    state.status.status.getSnapshot().hasEverSynced &&
    (state.options.lifecycle?.isOnline() ?? true)
  )
    startRecovery(state);
  state.connected = true;
  state.status.patch({
    connection: 'connecting',
    online: state.options.lifecycle?.isOnline() ?? true,
    lastError: null,
  });
  const seeded = seedLastSyncedAt({
    db: state.options.db,
    known: () => state.status.status.getSnapshot().lastSyncedAtMs,
    apply: (lastSyncedAtMs) => state.status.patch({ lastSyncedAtMs }),
  });
  await Promise.all([seeded, state.keeper.recall()]);
  if (superseded()) return;
  if (clear && !clear.canResume()) return disconnectState(state, clear.signal);
  startUploads(state);
  expectLiveUpdates(state);
  state.runtime.start();
  await attachLiveUpdates(state, () => mergeDeps(state));
  if (superseded()) return;
  if (clear && !clear.canResume()) return disconnectState(state, clear.signal);
  const needed = state.options.serverDemand.isNeeded();
  state.status.patch({ connection: needed ? 'syncing' : 'idle' });
}

async function stopSyncWork(
  state: LocalEngineState,
  signal?: AbortSignal
): Promise<void> {
  cancelBackgroundDetach(state);
  state.liveSocketBackgrounded = false;
  state.recovery.cancel();
  state.reachability.stop();
  state.disposeConnectivity?.();
  state.disposeConnectivity = null;
  state.connected = false;
  detachPush(state);
  const drains = Promise.all([...state.mutationDrains].map((drain) => drain()));
  await raceUntilAborted(drains, signal ?? null);
  await state.runtime.stopAndDrain();
  await state.uploadQueue.stop();
  await state.blobs.stop();
  await state.keeper.save();
  state.runtime.checks.reset();
  stopMergePreparation(state.options.db);
}

async function disconnectState(
  state: LocalEngineState,
  signal?: AbortSignal
): Promise<void> {
  await stopSyncWork(state, signal);
  state.status.patch({ connection: 'disconnected', hasSynced: false });
}

async function revokeDatabase(state: LocalEngineState): Promise<void> {
  state.disconnectGeneration += 1;
  state.watches.clearWarm();
  state.disposeExternalDbChanged?.();
  state.disposeExternalDbChanged = null;
  await stopSyncWork(state);
  await state.options.db.disconnect();
  await state.options.deleteDatabase();
  state.status.reset();
}

async function clearState(
  state: LocalEngineState,
  options: ClearLocalDataOptions = {}
): Promise<void> {
  if (options.reason === 'revoked') return revokeDatabase(state);
  const pending = prepareLocalClear(state, options);
  try {
    await disconnectState(state, pending.signal);
    const cleared = await pending.clear();
    if (cleared === 'closed') return;
    state.runtime.reset();
    state.watches.clearWarm();
    await replayAfterClear(state, cleared);
  } catch (error) {
    if (options.reason === 'signed-out' && pending.canResume())
      await connectState(state, pending);
    throw error;
  }
  if (pending.canResume()) await connectState(state, pending);
}

function subscribeQueryFor(
  state: LocalEngineState
): SyncEngine['subscribeQuery'] {
  return (name, params, options) =>
    state.runtime.subscribe({
      name,
      params,
      ...options,
    });
}

function toEngine(state: LocalEngineState): SyncEngine {
  const subscribeQuery = subscribeQueryFor(state);
  const outcomeReads = writeOutcomeReads({
    db: state.options.db,
    watch: (query) => state.watches.watch(query),
    clientId: state.options.getClientId,
    registry: state.options.mutationRegistry,
    surfacedMutationNames: state.options.surfacedMutationNames,
  });
  return {
    db: state.appDb,
    postWithdrawal: state.options.postWithdrawal,
    watch: <T extends Record<string, unknown>>(query: Sql<T>) =>
      state.watches.watch(query),
    openQuery: (def, params) => state.observers.open(def, params),
    connect: () => connectState(state),
    disconnect: () => {
      state.disconnectGeneration += 1;
      return disconnectState(state);
    },
    clearLocalData: (args) => clearState(state, args),
    waitForFirstSync: () =>
      Promise.all(state.sessionHandles.map((h) => h.waitForFirstSync())).then(
        () => undefined
      ),
    refreshQueries: (lists) =>
      lists === 'changed'
        ? state.runtime.wakeChangedAndDrain()
        : state.runtime.wakeAllAndDrain(),
    subscribeQuery,
    subscribeQueries: createSubscribeQueries(subscribeQuery),
    status: state.status.status,
    ...outcomeReads,
    openOperation: openOperationsOf({
      watch: (query) => state.watches.watch(query),
      mutationFeedback: outcomeReads.mutationFeedback,
      observers: state.observers,
      now: state.options.now,
      timers: state.options.timers,
    }),
    blobs: state.blobs.api,
    cancelUnacceptedMutation: mutationCanceller(state),
    trackUploadRetry: (id, signal) => state.uploadQueue.trackRetry(id, signal),
    wakeUploads: () => wakeUploads(state),
    shareWaitingChanges: () => state.uploadQueue.shareWaiting(),
    registerMutationDrain: registerMutationDrainFor(state),
    ensurePush: ensurePushFor(state, () => mergeDeps(state)),
  };
}

export async function createLocalSyncEngine(
  options: CreateLocalSyncEngineOptions
): Promise<SyncEngine> {
  const merged = withFrameworkOptions(options);
  const bus = createTableChangeBus();
  const [needsReplay] = await Promise.all([
    initializeLocalSchema(merged, bus),
    Promise.allSettled(loadMutationModules()),
  ]);
  if (needsReplay)
    await reapplyPendingAfterWipe(
      mergeDeps({ options: merged, bus }),
      'marked'
    );
  const status = createLocalSyncStatusStore();
  const state = createState(
    hearingServerTime(merged, status.patch),
    bus,
    status
  );
  reachServerWhenNeeded(state, () => mergeDeps(state));
  return toEngine(state);
}
