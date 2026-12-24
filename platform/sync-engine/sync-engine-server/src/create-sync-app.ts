import type { PubSub } from '@platform/pubsub-shared/interface';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { BlobStore } from '@platform/sync-engine-results-shared/blob-ref';
import type { MutationExecutorRegistry } from '@platform/sync-engine-results-shared/mutation-executor';
import { assertExecutorsMatchContracts } from '@platform/sync-engine-results-shared/mutation-executor';
import type { ResultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { assertRunnersMatchContracts } from '@platform/sync-engine-results-shared/result-runner';
import { withFrameworkQueries } from '@platform/sync-engine-results-shared/with-framework-queries';
import { FRAMEWORK_MUTATIONS } from '@platform/sync-engine-shared/acknowledge-write-rejection';
import { createMonotonicCheckpoint } from '@platform/sync-engine-shared/commit-checkpoint';
import { withFrameworkTopicMap } from '@platform/sync-engine-shared/framework-topic-map';
import type {
  ContentRules,
  MutationAuthorize,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import type { QueryRegistry } from '@platform/sync-engine-shared/queries-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import type { AuthErrorBody } from '@platform/sync-engine-shared/v2';
import { withFrameworkMutations } from '@platform/sync-engine-shared/with-framework-mutations';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { Hono } from 'hono';
import type { MutationLifecycle } from './mutation-lifecycle';
import { withFrameworkRunners } from './operation-query-runner';
import type { SyncSqlVariables } from './resolve-request-sql';
import {
  createSharedQueryCache,
  type QueryTruncation,
  type SharedQueryCache,
} from './run-query';
import type { ComposedQueryEnv } from './run-result-query';
import type { SyncAppAuth } from './sync-app-auth';
import { mountBlobRoutes } from './sync-app-blob-routes';
import type { MountMutationsRouteDeps } from './sync-app-mutations-route';
import { mountMutationsRoute } from './sync-app-mutations-route';
import type {
  MountQueryRoutesDeps,
  QueryBatchDbWrapOptions,
} from './sync-app-query-routes';
import { mountQueryRoutes } from './sync-app-query-routes';

export type CreateSyncAppDeps = MutationLifecycle & {
  readonly resolveAuth: (
    request: Request,
    sql?: SqlClient,
    mutationNames?: readonly string[],
    options?: { readonly readOnly?: boolean }
  ) => Promise<SyncAppAuth | AuthErrorBody>;
  readonly resolveAuthHint?: (request: Request) => SyncAppAuth | undefined;
  readonly getSql: () => SqlClient;
  readonly queries: QueryRegistry;
  readonly queryRunners?: ResultRunnerRegistry;
  readonly mutations: MutationRegistry;
  readonly executors?: MutationExecutorRegistry;
  readonly composed?: ComposedQueryEnv;
  readonly onOperationsAccepted?: () => Promise<void> | void;
  readonly blobs?: () => BlobStore;
  readonly now: () => number;
  readonly createId: CreateId;
  readonly pubsub?: PubSub;
  readonly nextCheckpoint?: () => string;
  readonly rowImageFanout?: boolean;
  readonly topicMap?: TopicMap;
  readonly strictQueryLimits?: boolean;
  readonly wrapQueryBatchDb?: (
    db: SqlClient,
    options?: QueryBatchDbWrapOptions
  ) => SqlClient;
  readonly wrapMutationBatchDb?: (db: SqlClient) => SqlClient;
  readonly onQueryTruncated?: (clip: QueryTruncation) => void;
  readonly authorizeMutation?: MutationAuthorize;
  readonly turnGames?: TurnGames;
  readonly rooms?: RoomServicePort;
  readonly contentRulesAt?: (atMs: number) => ContentRules;
  readonly onCommitted?: (
    captures: readonly WriteCaptureSnapshot[]
  ) => Promise<void>;
};

const FRAMEWORK_MUTATION_NAMES: ReadonlySet<string> = new Set(
  FRAMEWORK_MUTATIONS.map((m) => m.name)
);

function productOnly(authorize: MutationAuthorize): MutationAuthorize {
  return async (ctx) => {
    if (FRAMEWORK_MUTATION_NAMES.has(ctx.name)) return;
    await authorize(ctx);
  };
}

type SyncRegistries = {
  readonly mutations: MutationRegistry;
  readonly queries: QueryRegistry;
  readonly queryRunners: ResultRunnerRegistry;
  readonly nextCheckpoint: () => string;
};

function queryRoutesDeps(
  deps: CreateSyncAppDeps,
  registries: SyncRegistries,
  sharedQueryCache?: SharedQueryCache
): MountQueryRoutesDeps {
  return {
    resolveAuth: deps.resolveAuth,
    ...(deps.resolveAuthHint === undefined
      ? {}
      : { resolveAuthHint: deps.resolveAuthHint }),
    getSql: deps.getSql,
    queries: registries.queries,
    runners: registries.queryRunners,
    ...(deps.composed === undefined ? {} : { composed: deps.composed }),
    nextCheckpoint: registries.nextCheckpoint,
    now: deps.now,
    ...(deps.strictQueryLimits === true ? { strictQueryLimits: true } : {}),
    ...(deps.wrapQueryBatchDb === undefined
      ? {}
      : { wrapQueryBatchDb: deps.wrapQueryBatchDb }),
    ...(deps.onQueryTruncated === undefined
      ? {}
      : { onQueryTruncated: deps.onQueryTruncated }),
    ...(sharedQueryCache === undefined ? {} : { sharedQueryCache }),
  };
}

function mutationsTransportDeps(
  deps: CreateSyncAppDeps,
  topicMap: ReturnType<typeof withFrameworkTopicMap>
) {
  return {
    ...(deps.executors === undefined ? {} : { executors: deps.executors }),
    ...(deps.onOperationsAccepted === undefined
      ? {}
      : { onOperationsAccepted: deps.onOperationsAccepted }),
    ...(deps.pubsub !== undefined ? { pubsub: deps.pubsub } : {}),
    ...(deps.rowImageFanout === true ? { rowImageFanout: true } : {}),
    ...(topicMap !== undefined ? { topicMap } : {}),
    ...(deps.authorizeMutation !== undefined
      ? { authorize: productOnly(deps.authorizeMutation) }
      : {}),
  };
}

function mutationsDomainDeps(deps: CreateSyncAppDeps) {
  return {
    ...(deps.turnGames === undefined ? {} : { turnGames: deps.turnGames }),
    ...(deps.rooms === undefined ? {} : { rooms: deps.rooms }),
    ...(deps.contentRulesAt !== undefined
      ? { contentRulesAt: deps.contentRulesAt }
      : {}),
    ...(deps.wrapMutationTx === undefined
      ? {}
      : { wrapMutationTx: deps.wrapMutationTx }),
    ...(deps.wrapMutationBatchDb === undefined
      ? {}
      : { wrapMutationBatchDb: deps.wrapMutationBatchDb }),
    ...(deps.wrapQueryBatchDb === undefined
      ? {}
      : { wrapQueryBatchDb: deps.wrapQueryBatchDb }),
    ...(deps.onCommittedMutations === undefined
      ? {}
      : { onCommittedMutations: deps.onCommittedMutations }),
    ...(deps.settleCommitted === undefined
      ? {}
      : { settleCommitted: deps.settleCommitted }),
    ...(deps.onCommitted === undefined
      ? {}
      : { onCommitted: deps.onCommitted }),
  };
}

function mutationsRouteDeps(
  deps: CreateSyncAppDeps,
  registries: SyncRegistries
): MountMutationsRouteDeps {
  const topicMap = withFrameworkTopicMap(deps.topicMap);
  return {
    resolveAuth: deps.resolveAuth,
    ...(deps.resolveAuthHint === undefined
      ? {}
      : { resolveAuthHint: deps.resolveAuthHint }),
    getSql: deps.getSql,
    mutations: registries.mutations,
    now: deps.now,
    createId: deps.createId,
    nextCheckpoint: registries.nextCheckpoint,
    ...mutationsTransportDeps(deps, topicMap),
    ...mutationsDomainDeps(deps),
  };
}

export function createSyncApp(deps: CreateSyncAppDeps) {
  const registries: SyncRegistries = {
    nextCheckpoint:
      deps.nextCheckpoint ?? createMonotonicCheckpoint(deps.now).next,
    mutations: withFrameworkMutations(deps.mutations),
    queries: withFrameworkQueries(deps.queries),
    queryRunners: withFrameworkRunners(deps.queryRunners ?? {}),
  };
  assertExecutorsMatchContracts(registries.mutations, deps.executors ?? {});
  assertRunnersMatchContracts(registries.queries, registries.queryRunners);
  const app = new Hono<{ Variables: SyncSqlVariables }>();
  const sharedQueryCache =
    deps.pubsub === undefined ? undefined : createSharedQueryCache();
  mountQueryRoutes(app, queryRoutesDeps(deps, registries, sharedQueryCache));
  if (deps.blobs !== undefined)
    mountBlobRoutes(app, {
      resolveAuth: deps.resolveAuth,
      getSql: deps.getSql,
      getStore: deps.blobs,
      now: deps.now,
      createId: deps.createId,
    });
  mountMutationsRoute(app, mutationsRouteDeps(deps, registries));
  return app;
}
