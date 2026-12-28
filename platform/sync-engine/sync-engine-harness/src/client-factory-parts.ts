import type { Timers } from '@platform/clock-shared/types';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { runSqlStatements } from '@platform/sql-client-shared/statements';
import { unsafe } from '@platform/sql-shared/sql';
import { createLocalSyncEngine } from '@platform/sync-engine-client/create-local-sync-engine';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { createMutationClient } from '@platform/sync-engine-client/create-mutation-client';
import type { LocalDomainSchema } from '@platform/sync-engine-client/local-schema-migrate';
import { awaitMutationVerdict } from '@platform/sync-engine-client/mutation-status';
import {
  HARNESS_QUERY_RECONCILE_INTERVAL_MS,
  QUERY_RECONCILE_INTERVAL_MS,
} from '@platform/sync-engine-client/subscription-runtime';
import type {
  CreateLocalSyncEngineOptions,
  SyncEngine,
} from '@platform/sync-engine-client/sync-engine-port';
import { SyncApiAuthError } from '@platform/sync-engine-client/sync-http-client';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type {
  MutationEnv,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import type {
  QueryChannelsCtx,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import { recordBestEffortFailure } from './best-effort-failure';
import type { DatabaseTab } from './database-tabs';
import type {
  HarnessPushChannels,
  HarnessSessionQuery,
} from './harness-domain-pack';
import { emptyHarnessPushChannels } from './harness-domain-pack';
import type { HarnessHttpClient } from './http-bridge';

export type HarnessAuthStatus =
  | 'valid'
  | 'expired'
  | 'refreshUnavailable'
  | 'revoked'
  | 'upgrade_required';

export type HarnessAuthControl = {
  readonly getStatus: () => HarnessAuthStatus;
  readonly onRequest?: (status: HarnessAuthStatus) => void;
  readonly refreshExpired: () => void;
};

type HarnessClientLifecycle = {
  readonly lifecycle: AppLifecycle;
  readonly setForeground: (value: boolean) => void;
  readonly setOnline: (value: boolean) => void;
};

export type CreateEngineOptionsArgs = {
  readonly db: SqlClient;
  readonly onSavedByAnotherTab: DatabaseTab['onSavedByAnotherTab'];
  readonly tables: LocalDomainSchema;
  readonly mutations: MutationRegistry;
  readonly queries: QueryRegistry;
  readonly getEnv: () => MutationEnv;
  readonly deviceId: string;
  readonly actorId: string;
  readonly http: HarnessHttpClient;
  readonly lifecycle: HarnessClientLifecycle;
  readonly now: () => number;
  readonly random: () => number;
  readonly timers: Timers;
  readonly createId: () => string;
  readonly createPubSub: () => PubSub;
  readonly rowImageFanout?: boolean;
  readonly bufferOutboundLive?: boolean;
  readonly atAppPace?: boolean;
  readonly sessionQuery: {
    readonly name: string;
    readonly params: Readonly<Record<string, unknown>>;
  };
  readonly alsoOpen?: readonly HarnessSessionQuery[];
  readonly createPushChannels?: (args: {
    readonly db: SqlClient;
    readonly actorId: string;
  }) => HarnessPushChannels;
  readonly topicMap?: TopicMap;
  readonly defaultEntryChannel?: (
    params: unknown,
    ctx: QueryChannelsCtx
  ) => readonly Topic[];
  readonly authControl?: HarnessAuthControl;
  readonly schemaEpoch?: number;
  readonly onLocalMigratePhase?: CreateLocalSyncEngineOptions['onLocalMigratePhase'];
};

async function wipeIdentityDb(db: SqlClient): Promise<void> {
  const rows = await db.query(
    unsafe<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`
    )
  );
  await runSqlStatements(
    db,
    rows.map((row) => unsafe(`DROP TABLE IF EXISTS "${row.name}"`))
  );
}

function withHarnessAuthRetry<T>(
  auth: HarnessAuthControl | undefined,
  fn: () => Promise<T>
): Promise<T> {
  if (auth === undefined) return fn();
  const run = async (): Promise<T> => {
    const status = auth.getStatus();
    auth.onRequest?.(status);
    if (status === 'revoked') {
      throw new SyncApiAuthError('revoked');
    }
    if (status === 'upgrade_required') {
      throw new SyncApiAuthError('upgrade_required');
    }
    if (status === 'refreshUnavailable') {
      throw new SyncApiAuthError('expired');
    }
    if (status === 'expired') {
      auth.refreshExpired();
    }
    return fn();
  };
  return run().catch(async (error) => {
    if (
      error instanceof SyncApiAuthError &&
      error.reason === 'expired' &&
      auth.getStatus() !== 'refreshUnavailable'
    ) {
      auth.refreshExpired();
      return fn();
    }
    throw error;
  });
}

export async function createEngineFromParts(
  args: CreateEngineOptionsArgs
): Promise<SyncEngine> {
  const auth = args.authControl;
  return createLocalSyncEngine({
    db: args.db,
    subscribeExternalDbChanged: args.onSavedByAnotherTab,
    localSchema: args.tables,
    mutationRegistry: args.mutations,
    getMutationEnv: args.getEnv,
    getClientId: () => args.deviceId,
    sessionQueries: [args.sessionQuery, ...(args.alsoOpen ?? [])],
    postQueries: (rs) =>
      withHarnessAuthRetry(auth, () => args.http.postQueries(rs)),
    postMutations: (ms) =>
      withHarnessAuthRetry(auth, () => args.http.postMutations(ms)),
    isAuthRevoked: (error) =>
      error instanceof SyncApiAuthError && error.reason === 'revoked',
    deleteDatabase: async () => {
      try {
        await wipeIdentityDb(args.db);
      } catch (error: unknown) {
        recordBestEffortFailure('identity database wipe', error);
      }
    },
    lifecycle: args.lifecycle.lifecycle,
    now: args.now,
    random: args.random,
    timers: args.timers,
    createId: args.createId,
    reconcileIntervalMs:
      args.atAppPace === true
        ? QUERY_RECONCILE_INTERVAL_MS
        : HARNESS_QUERY_RECONCILE_INTERVAL_MS,
    ...(args.schemaEpoch !== undefined
      ? { schemaEpoch: args.schemaEpoch }
      : {}),
    ...(args.onLocalMigratePhase !== undefined
      ? { onLocalMigratePhase: args.onLocalMigratePhase }
      : {}),
    push: {
      queryRegistry: args.queries,
      createPubSub: args.createPubSub,
      ...(args.createPushChannels?.({
        db: args.db,
        actorId: args.actorId,
      }) ?? emptyHarnessPushChannels(args.actorId)),
      rowImageFanout: args.rowImageFanout !== false,
      ...(args.bufferOutboundLive === true ? { bufferOutboundLive: true } : {}),
      ...(args.topicMap !== undefined ? { topicMap: args.topicMap } : {}),
      ...(args.defaultEntryChannel !== undefined
        ? { defaultEntryChannel: args.defaultEntryChannel }
        : {}),
    },
  });
}

export type CreateMutationSideArgs = {
  readonly mutations: MutationRegistry;
  readonly getEnv: () => MutationEnv;
  readonly deviceId: string;
  readonly createId: () => string;
  readonly lifecycle: HarnessClientLifecycle;
  readonly engine: SyncEngine;
};

export function createMutationSide(
  args: CreateMutationSideArgs
): MutationClient {
  const client = createMutationClient({
    db: args.engine.db,
    registry: args.mutations,
    env: args.getEnv(),
    ids: { clientId: args.deviceId },
    connectivity: { isOnline: () => args.lifecycle.lifecycle.isOnline() },
    createId: args.createId,
    awaitVerdict: (mutationId) => awaitMutationVerdict(args.engine, mutationId),
    onQueued: ({ mutation, args: mutationArgs, capture }) => {
      args.engine.wakeUploads();
      args.engine.notifyLocalMutation(mutation, mutationArgs, capture);
    },
  });
  args.engine.registerMutationDrain(() => client.drain());
  return client;
}
