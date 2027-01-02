import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import { createLogger } from '@platform/logger-shared/logger';
import type { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import type { PubSub } from '@platform/pubsub-shared/interface';
import { PubSubNotSupportedError } from '@platform/pubsub-shared/pubsub-not-supported-error';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { withPostgresTransactionBatching } from '@platform/sql-client-postgres-server/batch-postgres-tx';
import { withPostgresReadBatching } from '@platform/sql-client-postgres-server/coalesce-postgres-reads';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { propagateRequestMeta } from '@platform/sql-client-shared/statement-cache';
import type { MutationExecutorRegistry } from '@platform/sync-engine-results-shared/mutation-executor';
import type { ResultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import type { CreateSyncAppDeps } from '@platform/sync-engine-server/create-sync-app';
import { createSyncApp as createSyncEngineApp } from '@platform/sync-engine-server/create-sync-app';
import { createExternalReads } from '@platform/sync-engine-server/external-reads';
import { createObjectStoreBlobStore } from '@platform/sync-engine-server/object-store-blob-store';
import { createMonotonicCheckpoint } from '@platform/sync-engine-shared/commit-checkpoint';
import type { MutationAuthorize } from '@platform/sync-engine-shared/mutations-types';
import type { ComposedSubs } from '@product/app-module-shared/compose';
import { serverPubSub } from '@product/app-pubsub-server/server-pubsub';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import type { ModerationRules } from '@product/moderation-shared/moderation-rules';
import { authorizeAppMutation } from '@product/permissions-shared/authorize-app-mutation';
import { MUTATION_ACTIONS } from '@product/permissions-shared/mutation-actions';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { Hono } from 'hono';
import { settleAfterResponse } from './after-response';
import { takeLiveSearchIdentity } from './live-search-request';
import {
  drainCommittedMutationOutbox,
  scopeMutationOutbox,
} from './mutation-outbox';
import type { OperationHost } from './operation-host';
import { createOperationHost } from './operation-host';
import { withFreshOutboxConnectionRetry } from './outbox-connection-retry';
import {
  drainAndNotifyOutbox,
  kickRequestPassOns,
  prepareOutboxConsumers,
  requestOutboxRegistry,
} from './outbox-drain';
import { capturedOutboxScope, consumersForEvents } from './outbox-event-scope';
import { countTruncatedQuery } from './query-truncation';
import { queryBatchConnectionCount } from './request-db-middleware';
import { reserveOpponentSearch } from './reserve-opponent-search';
import {
  createSaveAuthHintCache,
  resolveSaveAuth,
  type SaveAuthHintCache,
} from './resolve-save-auth';
import type { ServerHosts } from './server-hosts';

function openRequestSqlClient(): SqlClient {
  const requestStore = apiRequestAsyncLocalStorage.getStore();
  assert.defined(requestStore, 'sync sql: request store missing');
  return requestStore.sqlClient;
}

function requestBlobStore() {
  const store = apiRequestAsyncLocalStorage.getStore();
  assert.defined(store, 'blobs: request store missing');
  return createObjectStoreBlobStore(store.objectStore);
}

function resolveScopedPubSub(explicit?: PubSub): PubSub | undefined {
  return (
    explicit ?? apiRequestAsyncLocalStorage.getStore()?.pubsub ?? serverPubSub()
  );
}

function createServerScopedPubSub(explicit?: PubSub): PubSub {
  return {
    async publish(topic, data) {
      const pubsub = resolveScopedPubSub(explicit);
      if (pubsub === undefined) return;
      await pubsub.publish(topic, data);
    },
    async publishBatch(messages) {
      const pubsub = resolveScopedPubSub(explicit);
      if (pubsub === undefined) return;
      if (pubsub.publishBatch !== undefined) {
        await pubsub.publishBatch(messages);
        return;
      }
      await Promise.all(
        messages.map((message) => pubsub.publish(message.topic, message.data))
      );
    },
    subscribe() {
      throw new PubSubNotSupportedError('API pubsub is publish-only');
    },
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
}

async function runAcceptedOperations(
  operations: OperationHost,
  consumerRegistry: OutboxConsumerRegistry,
  nextCheckpoint: () => string,
  deps: Pick<SyncAppDeps, 'app' | 'pubsub'>
): Promise<void> {
  const store = apiRequestAsyncLocalStorage.getStore();
  assert.defined(store, 'operations: request store missing');
  await operations.runWithinBudget(store.sqlClient, store.objectStore);
  await drainAndNotifyOutbox({
    db: store.sqlClient,
    clock: store.clock,
    createId: store.createId,
    objectStore: store.objectStore,
    consumerRegistry,
    topicMap: deps.app.topicMap,
    ...(deps.pubsub === undefined ? {} : { pubsub: deps.pubsub }),
    nextCheckpoint,
  });
}

type SyncAppDeps = {
  readonly app: ComposedSubs;
  readonly outboxConsumers: OutboxConsumerRegistry;
  readonly authorizeServerMutation?: MutationAuthorize;
  readonly queryRunners?: ResultRunnerRegistry;
  readonly executors?: MutationExecutorRegistry;
  readonly timers: Timers;
  readonly hosts: ServerHosts;
  readonly pubsub?: PubSub | undefined;
  readonly rooms?: RoomServicePort;
  readonly now: () => number;
  readonly createId: () => string;
  readonly nextCheckpoint?: () => string;
  readonly moderation: ModerationRules;
  readonly authHintCache?: SaveAuthHintCache;
  readonly strictQueryLimits?: boolean;
};

function createCheckpointSource(now: () => number): () => string {
  return createMonotonicCheckpoint(now).next;
}

function authorizesByReadingOnly(name: string): boolean {
  const action = MUTATION_ACTIONS[name];
  return action !== 'quota' && action !== PERMISSION.profileDeleteAccount;
}

async function checkInOneRoundTrip(
  checks: readonly (MutationAuthorize | undefined)[],
  ctx: Parameters<MutationAuthorize>[0]
): Promise<void> {
  const pending = checks.map(async (check) => check?.(ctx));
  await Promise.allSettled(pending);
  for (const check of pending) await check;
}

function composeAuthorize(deps: SyncAppDeps): MutationAuthorize {
  return async (ctx) => {
    if (authorizesByReadingOnly(ctx.name)) {
      await checkInOneRoundTrip(
        [
          authorizeAppMutation,
          deps.app.authorizeMutation,
          deps.authorizeServerMutation,
        ],
        ctx
      );
    } else {
      await authorizeAppMutation(ctx);
      await deps.app.authorizeMutation(ctx);
      await deps.authorizeServerMutation?.(ctx);
    }
  };
}

function committedMutationsDrain(
  deps: SyncAppDeps,
  nextCheckpoint: () => string,
  timestampColumns: ReadonlySet<string>,
  tableColumns: ReadonlyMap<string, readonly string[]>
): NonNullable<CreateSyncAppDeps['onCommittedMutations']> {
  return async (batch) => {
    const store = apiRequestAsyncLocalStorage.getStore();
    assert.defined(store, 'sync outbox: request store missing');
    const drainDb = withPostgresTransactionBatching(batch.db, {
      timestampColumns,
      tableColumns,
    });
    if (batch.captures !== undefined) {
      const due = capturedOutboxScope(batch.captures, store.clock.now());
      if (due.eventIds.length === 0) return;
      const eager = requestOutboxRegistry(deps.outboxConsumers);
      const matching =
        due.eventTypes === undefined
          ? eager
          : consumersForEvents(eager, new Set(due.eventTypes));
      if (due.eventIds.length * matching.all().length <= 50) {
        kickRequestPassOns({
          db: drainDb,
          clock: store.clock,
          createId: store.createId,
          objectStore: store.objectStore,
          registry: matching,
          eventIds: due.eventIds,
        });
      }
      await prepareOutboxConsumers(due.eventTypes);
    } else {
      await prepareOutboxConsumers();
    }
    const consumerRegistry = requestOutboxRegistry(deps.outboxConsumers);
    await withFreshOutboxConnectionRetry({
      openFreshSqlClient: store.openFreshSqlClient,
      run: (freshDb, onLeaseReleaseFailed) =>
        drainCommittedMutationOutbox({
          batch:
            freshDb === undefined
              ? { ...batch, db: drainDb }
              : {
                  ...batch,
                  db: withPostgresTransactionBatching(freshDb, {
                    timestampColumns,
                    tableColumns,
                  }),
                },
          consumerRegistry,
          topicMap: deps.app.topicMap,
          ...(deps.pubsub === undefined ? {} : { pubsub: deps.pubsub }),
          nextCheckpoint,
          objectStore: store.objectStore,
          clock: store.clock,
          createId: store.createId,
          onLeaseReleaseFailed,
        }),
    });
  };
}

function collectTimestampColumns(
  tables: ComposedSubs['tables']
): ReadonlySet<string> {
  const columns = new Set<string>(['created_at', 'updated_at', 'deleted_at']);
  const nonTimestamp = new Set<string>();
  for (const table of tables) {
    for (const [name, col] of Object.entries(table._slice.columns)) {
      if (col.type === 'timestamp') columns.add(name);
      else nonTimestamp.add(name);
    }
  }
  for (const name of nonTimestamp) columns.delete(name);
  return columns;
}

function collectTableColumns(
  tables: ComposedSubs['tables']
): ReadonlyMap<string, readonly string[]> {
  const byTable = new Map<string, readonly string[]>();
  for (const table of tables) {
    const cols = new Set<string>([
      'id',
      'created_at',
      'updated_at',
      'deleted_at',
      ...Object.keys(table._slice.columns),
    ]);
    byTable.set(table.name, [...cols]);
  }
  return byTable;
}

type SyncEngineRequestSettings = Omit<
  CreateSyncAppDeps,
  'executors' | 'composed' | 'onOperationsAccepted' | 'onCommittedMutations'
>;

function wrapMutationBatchClient(
  db: SqlClient,
  timestampColumns: ReadonlySet<string>,
  tableColumns: ReadonlyMap<string, readonly string[]>
): SqlClient {
  const batched = withPostgresTransactionBatching(db, {
    timestampColumns,
    tableColumns,
    inTransaction: true,
  });
  return propagateRequestMeta(batched, {
    ...('dbScope' in batched && batched.dbScope !== undefined
      ? { dbScope: batched.dbScope }
      : {}),
    connect: () => batched.connect(),
    disconnect: () => batched.disconnect(),
    prepare: (query) => batched.prepare(query),
    query: (query) => batched.query(query),
    run: (query) => batched.run(query),
    transaction: (fn, mode) => batched.transaction(fn, mode),
  });
}

function syncEngineRequestSettings(args: {
  readonly deps: SyncAppDeps;
  readonly mutations: SyncEngineRequestSettings['mutations'];
  readonly authorize: MutationAuthorize;
  readonly nextCheckpoint: () => string;
  readonly timestampColumns: ReadonlySet<string>;
  readonly tableColumns: ReadonlyMap<string, readonly string[]>;
}): SyncEngineRequestSettings {
  const {
    deps,
    mutations,
    authorize,
    nextCheckpoint,
    timestampColumns,
    tableColumns,
  } = args;
  const prefetchAccountPrivacy = deps.app.tableNames.includes(
    'profile_account_privacy'
  );
  const authHintCache = deps.authHintCache ?? createSaveAuthHintCache(deps.now);
  return {
    blobs: requestBlobStore,
    resolveAuth: (request, sql, mutationNames) =>
      resolveSaveAuth(request, sql, {
        prefetchAccountPrivacy,
        authHintCache,
        ...(mutationNames === undefined ? {} : { mutationNames }),
      }),
    resolveAuthHint: (request) => authHintCache.read(request),
    getSql: openRequestSqlClient,
    queries: deps.app.queries,
    ...(deps.queryRunners === undefined
      ? {}
      : { queryRunners: deps.queryRunners }),
    mutations,
    wrapMutationTx: (input) => scopeMutationOutbox(input, deps.outboxConsumers),
    authorizeMutation: authorize,
    now: deps.now,
    createId: deps.createId,
    turnGames: deps.app.turnGames,
    ...(deps.rooms === undefined ? {} : { rooms: deps.rooms }),
    contentRulesAt: (atMs) => deps.moderation.at(atMs),
    pubsub: createServerScopedPubSub(deps.pubsub),
    rowImageFanout: true,
    topicMap: deps.app.topicMap,
    nextCheckpoint,
    wrapQueryBatchDb: (db, options) =>
      withPostgresReadBatching(db, {
        timestampColumns,
        lanes: options?.lanes ?? queryBatchConnectionCount(options?.batchSize),
      }),
    wrapMutationBatchDb: (db) =>
      wrapMutationBatchClient(db, timestampColumns, tableColumns),
    ...(deps.strictQueryLimits === true ? { strictQueryLimits: true } : {}),
    onQueryTruncated: countTruncatedQuery(
      createLogger({ name: 'sync:query', now: deps.now })
    ),
  };
}

function liveSearchApp(settings: ReturnType<typeof syncEngineRequestSettings>) {
  return new Hono().post('/mutations', (ctx, next) => {
    const identity = takeLiveSearchIdentity(ctx.req.raw);
    if (identity === undefined) return next();
    return reserveOpponentSearch(settings, ctx.req.raw, identity);
  });
}

export async function createSyncApp(deps: SyncAppDeps) {
  const nextCheckpoint =
    deps.nextCheckpoint ?? createCheckpointSource(deps.now);
  const mutations = await deps.app.mutations();
  const authorize = composeAuthorize(deps);
  const executors = deps.executors ?? {};
  const operations = createOperationHost({
    mutations,
    executors,
    now: deps.now,
    createId: deps.createId,
    timers: deps.timers,
    authorize,
    pubsub: () => resolveScopedPubSub(deps.pubsub) ?? null,
  });
  deps.hosts.operations.install(operations);
  const external = createExternalReads({ now: deps.now, timers: deps.timers });
  deps.hosts.externalReads.install(external);
  const timestampColumns = collectTimestampColumns(deps.app.tables);
  const tableColumns = collectTableColumns(deps.app.tables);
  const settings = syncEngineRequestSettings({
    deps,
    mutations,
    authorize,
    nextCheckpoint,
    timestampColumns,
    tableColumns,
  });
  const engine = createSyncEngineApp({
    ...settings,
    executors,
    composed: { external, timers: deps.timers },
    onOperationsAccepted: async () => {
      const store = apiRequestAsyncLocalStorage.getStore();
      assert.defined(store, 'operations: request store missing');
      kickRequestPassOns({
        db: store.sqlClient,
        clock: store.clock,
        createId: store.createId,
        objectStore: store.objectStore,
        registry: requestOutboxRegistry(deps.outboxConsumers),
      });
      await prepareOutboxConsumers();
      await runAcceptedOperations(
        operations,
        requestOutboxRegistry(deps.outboxConsumers),
        nextCheckpoint,
        deps
      );
    },
    onCommittedMutations: committedMutationsDrain(
      deps,
      nextCheckpoint,
      timestampColumns,
      tableColumns
    ),
    settleCommitted: settleAfterResponse,
  });
  return liveSearchApp(settings).route('/', engine);
}
