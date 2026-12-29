import type { PubSub } from '@platform/pubsub-shared/interface';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { LocalDomainSchema } from '@platform/sync-engine-client/local-schema-migrate';
import type { BlobStore } from '@platform/sync-engine-results-shared/blob-ref';
import type { BlobTransport } from '@platform/sync-engine-results-shared/blob-wire';
import type { MutationExecutorRegistry } from '@platform/sync-engine-results-shared/mutation-executor';
import { assertExecutorsMatchContracts } from '@platform/sync-engine-results-shared/mutation-executor';
import type { ResultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { withFrameworkQueries } from '@platform/sync-engine-results-shared/with-framework-queries';
import {
  blobUploadStatus,
  completeBlob,
  storeBlobChunk,
} from '@platform/sync-engine-server/blob-upload';
import { pruneMutationArtifacts } from '@platform/sync-engine-server/known-mutations';
import { notifyChannels } from '@platform/sync-engine-server/notify-channels';
import { withFrameworkRunners } from '@platform/sync-engine-server/operation-query-runner';
import type { ComposedQueryEnv } from '@platform/sync-engine-server/run-result-query';
import type { MonotonicCheckpoint } from '@platform/sync-engine-shared/commit-checkpoint';
import { createMonotonicCheckpoint } from '@platform/sync-engine-shared/commit-checkpoint';
import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';
import type { QueryRegistry } from '@platform/sync-engine-shared/queries-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import { withFrameworkTopicMap } from '@platform/sync-engine-shared/topic-map';
import { withFrameworkMutations } from '@platform/sync-engine-shared/with-framework-mutations';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { EdgeFaultController } from './edge-faults';
import type { HarnessHttpServerHandlers } from './http-bridge-types';
import { openHarnessSqliteServer } from './open-harness-sqlite';
import type {
  HarnessServerAuth,
  HarnessServerHandlerCtx,
} from './server-handlers';
import { createHandleMutations, createHandleQuery } from './server-handlers';

export type HarnessServer = {
  readonly db: SqlClient;
  readonly handlers: HarnessHttpServerHandlers;
  readonly setAuth: (auth: HarnessServerAuth) => void;
  readonly blobTransport: (clientNode: string) => BlobTransport;
  readonly pruneArtifacts: (olderThanMs: number) => Promise<void>;
  readonly notifyFanout: (args: {
    readonly topics: readonly string[];
    readonly tables: readonly string[];
    readonly label: string;
    readonly isLost?: boolean;
  }) => Promise<void>;
  readonly checkpointHighWater: () => bigint;
  readonly dispose: () => Promise<void>;
};

export type OpenHarnessServerArgs = {
  readonly now: () => number;
  readonly createId: CreateId;
  readonly pubsub: PubSub;
  readonly resolveAuth: (clientId: string) => HarnessServerAuth;
  readonly mutationRegistry: MutationRegistry;
  readonly queryRegistry: QueryRegistry;
  readonly queryRunners?: ResultRunnerRegistry;
  readonly localSchema: LocalDomainSchema;
  readonly rowImageFanout?: boolean;
  readonly faults?: EdgeFaultController;
  readonly topicMap?: TopicMap;
  readonly checkpoint?: MonotonicCheckpoint;
  readonly executors?: MutationExecutorRegistry;
  readonly composed?: ComposedQueryEnv;
  readonly onOperationsAccepted?: () => void;
  readonly blobStore?: BlobStore;
  readonly existingDb?: SqlClient;
  readonly onDisposeDb?: () => Promise<void>;
  readonly checkpointFloor?: bigint;
};

function buildHandlerCtx(args: {
  readonly db: SqlClient;
  readonly now: () => number;
  readonly createId: CreateId;
  readonly pubsub: PubSub;
  readonly resolveAuth: (clientId: string) => HarnessServerAuth;
  readonly mutations: MutationRegistry;
  readonly queries: QueryRegistry;
  readonly runners?: ResultRunnerRegistry;
  readonly getAuth: () => HarnessServerAuth;
  readonly setAuth: (auth: HarnessServerAuth) => void;
  readonly nextCheckpoint: () => string;
  readonly rowImageFanout: boolean;
  readonly faults?: EdgeFaultController;
  readonly topicMap?: TopicMap;
  readonly executors?: MutationExecutorRegistry;
  readonly composed?: ComposedQueryEnv;
  readonly onOperationsAccepted?: () => void;
}): HarnessServerHandlerCtx {
  const topicMap = withFrameworkTopicMap(args.topicMap);
  const { faults } = args;
  return {
    db: args.db,
    now: args.now,
    createId: args.createId,
    pubsub: args.pubsub,
    resolveAuth: args.resolveAuth,
    mutations: args.mutations,
    queries: args.queries,
    ...(args.runners === undefined ? {} : { runners: args.runners }),
    ...(args.executors === undefined ? {} : { executors: args.executors }),
    ...(args.composed === undefined ? {} : { composed: args.composed }),
    ...(args.onOperationsAccepted === undefined
      ? {}
      : { onOperationsAccepted: args.onOperationsAccepted }),
    getAuth: args.getAuth,
    setAuth: args.setAuth,
    nextCheckpoint: args.nextCheckpoint,
    rowImageFanout: args.rowImageFanout,
    ...(topicMap !== undefined ? { topicMap } : {}),
    ...(faults !== undefined
      ? { shouldFailPublish: () => faults.takePublishFault() }
      : {}),
  };
}

function authForQuery(
  ctx: Pick<HarnessServerHandlerCtx, 'resolveAuth' | 'getAuth'>,
  clientNode: string | undefined
): HarnessServerAuth {
  if (clientNode === undefined || clientNode.length === 0) {
    return ctx.getAuth();
  }
  const byDevice = ctx.resolveAuth(`device:${clientNode}`);
  if (!byDevice.isAnon) return byDevice;
  const byNode = ctx.resolveAuth(clientNode);
  if (!byNode.isAnon) return byNode;
  return ctx.getAuth();
}

async function openServerDb(
  args: OpenHarnessServerArgs
): Promise<{ readonly db: SqlClient; readonly closeDb: () => Promise<void> }> {
  if (args.existingDb !== undefined)
    return {
      db: args.existingDb,
      closeDb: args.onDisposeDb ?? (() => Promise.resolve()),
    };
  const bundle = await openHarnessSqliteServer(args.localSchema);
  return { db: bundle.sqlClient, closeDb: () => bundle.close() };
}

function serverBlobTransport(
  args: OpenHarnessServerArgs,
  db: SqlClient,
  actorId: string
): BlobTransport {
  const service = () => {
    if (args.blobStore === undefined)
      throw new Error('harness: no blob store configured');
    return {
      db,
      store: args.blobStore,
      now: args.now,
      createId: args.createId,
    };
  };
  return {
    putChunk: (chunk) => storeBlobChunk(service(), actorId, chunk),
    status: (id) => blobUploadStatus(service(), actorId, id),
    complete: (id) => completeBlob(service(), actorId, id),
  };
}

function buildServerRegistries(args: OpenHarnessServerArgs) {
  const mutations = withFrameworkMutations(args.mutationRegistry);
  const queries = withFrameworkQueries(args.queryRegistry);
  const runners = withFrameworkRunners(args.queryRunners ?? {});
  assertExecutorsMatchContracts(mutations, args.executors ?? {});
  return { mutations, queries, runners };
}

function createStickyAuth(): {
  readonly get: () => HarnessServerAuth;
  readonly set: (auth: HarnessServerAuth) => void;
} {
  let stickyAuth: HarnessServerAuth = {
    actorId: 'server',
    deviceId: 'server',
    accountId: null,
    isAnon: true,
  };
  return {
    get: () => stickyAuth,
    set: (auth) => {
      stickyAuth = auth;
    },
  };
}

function serverCheckpoints(args: OpenHarnessServerArgs): MonotonicCheckpoint {
  return (
    args.checkpoint ??
    createMonotonicCheckpoint(
      args.now,
      args.checkpointFloor !== undefined
        ? { initialLast: args.checkpointFloor }
        : undefined
    )
  );
}

function createServerHandlers(
  ctx: HarnessServerHandlerCtx
): HarnessHttpServerHandlers {
  const handleOneQuery = createHandleQuery(ctx);
  const handleMutations = createHandleMutations(ctx);
  return {
    handleQuery: (reqs, clientNode) => {
      const auth = authForQuery(ctx, clientNode);
      return Promise.all(reqs.map((r) => handleOneQuery(r, auth)));
    },
    handleMutations,
  };
}

export async function openHarnessServer(
  args: OpenHarnessServerArgs
): Promise<HarnessServer> {
  const { db, closeDb } = await openServerDb(args);
  const registries = buildServerRegistries(args);
  const sticky = createStickyAuth();
  const checkpoints = serverCheckpoints(args);

  const ctx = buildHandlerCtx({
    db,
    now: args.now,
    createId: args.createId,
    pubsub: args.pubsub,
    resolveAuth: args.resolveAuth,
    mutations: registries.mutations,
    queries: registries.queries,
    runners: registries.runners,
    ...(args.executors === undefined ? {} : { executors: args.executors }),
    ...(args.composed === undefined ? {} : { composed: args.composed }),
    ...(args.onOperationsAccepted === undefined
      ? {}
      : { onOperationsAccepted: args.onOperationsAccepted }),
    getAuth: sticky.get,
    setAuth: sticky.set,
    nextCheckpoint: checkpoints.next,
    rowImageFanout: args.rowImageFanout !== false,
    ...(args.topicMap !== undefined ? { topicMap: args.topicMap } : {}),
    ...(args.faults !== undefined ? { faults: args.faults } : {}),
  });

  return {
    db,
    setAuth: sticky.set,
    handlers: createServerHandlers(ctx),
    blobTransport: (clientNode) =>
      serverBlobTransport(args, db, authForQuery(ctx, clientNode).actorId),
    pruneArtifacts: (olderThanMs) =>
      pruneMutationArtifacts(db, olderThanMs, new Date(args.now())),
    notifyFanout: async ({ topics, tables, label, isLost = false }) => {
      await notifyChannels({
        pubsub: isLost ? null : args.pubsub,
        sql: db,
        topics: [...topics],
        tables: [...tables],
        label,
        now: args.now,
      });
    },
    checkpointHighWater: checkpoints.highWater,
    dispose: () => closeDb(),
  };
}
