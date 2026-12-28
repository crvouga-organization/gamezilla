import { Database } from 'bun:sqlite';
import type { Timers } from '@platform/clock-shared/types';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import type { LocalDomainSchema } from '@platform/sync-engine-client/local-schema-migrate';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type {
  Mutation,
  MutationEnv,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import type {
  QueryChannelsCtx,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import type {
  HarnessClient,
  HarnessClientDbBundle,
  HarnessClientLifecycle,
} from './client';
import type { HarnessAuthControl } from './client-factory-parts';
import {
  createEngineFromParts,
  createMutationSide,
} from './client-factory-parts';
import { createDatabaseTabs } from './database-tabs';
import { decorateHarnessClient } from './decorate-harness-client';
import type { DurableCrashPointController } from './durable-crash-points';
import type { EdgeFaultController } from './edge-faults';
import type {
  HarnessPushChannels,
  HarnessSessionQuery,
} from './harness-domain-pack';
import type { HarnessHttpClient } from './http-bridge';
import { createSerialSqlClient } from './serial-sql';
import type { HarnessServer } from './server';
import type { HarnessServerAuth } from './server-handlers';
import { tamperTargets } from './storage-faults';
import { UNRESTRICTED_CONTENT } from './unrestricted-content';

export type BuildHarnessClientArgs = {
  readonly id: string;
  readonly actorId: string;
  readonly deviceId: string;
  readonly now: () => number;
  readonly random: () => number;
  readonly timers: Timers;
  readonly createId: () => string;
  readonly http: HarnessHttpClient;
  readonly server: HarnessServer;
  readonly auth: HarnessServerAuth;
  readonly createPubSub: () => PubSub;
  readonly pubsubRemakeCount: () => number;
  readonly subscribedTopics: () => readonly string[];
  readonly tableRegistry: LocalDomainSchema;
  readonly mutationRegistry: MutationRegistry;
  readonly queryRegistry: QueryRegistry;
  readonly alsoOpen?: readonly HarnessSessionQuery[];
  readonly sessionQuery: {
    readonly name: string;
    readonly params: Readonly<Record<string, unknown>>;
  };
  readonly createPushChannels?: (args: {
    readonly db: SqlClient;
    readonly actorId: string;
  }) => HarnessPushChannels;
  readonly topicMap?: TopicMap;
  readonly defaultEntryChannel?: (
    params: unknown,
    ctx: QueryChannelsCtx
  ) => readonly Topic[];
  readonly rowImageFanout?: boolean;
  readonly bufferOutboundLive?: boolean;
  readonly atAppPace?: boolean;
  readonly authControl?: HarnessAuthControl;
  readonly schemaEpoch?: number;
  readonly faults?: EdgeFaultController;
  readonly storagePressure?: import('./storage-pressure').StoragePressureController;
  readonly durableCrashPoints?: DurableCrashPointController<HarnessClientDbBundle>;
  readonly existingDb?: HarnessClientDbBundle;
};

async function openMemoryDb(
  args: BuildHarnessClientArgs
): Promise<HarnessClientDbBundle> {
  const raw = new Database(':memory:');
  const db = new SqlClientImplBunSqlite(raw);
  await db.connect();
  const serial = createSerialSqlClient(db);
  return {
    raw: db,
    serial: args.storagePressure?.wrap(args.id, serial) ?? serial,
    tabs: createDatabaseTabs(args.timers),
    tamperTargets: (domain) => tamperTargets(raw, domain),
  };
}

function wireHttp(
  http: HarnessHttpClient,
  server: HarnessServer,
  auth: HarnessServerAuth
): HarnessHttpClient {
  return {
    postQueries: async (reqs) => {
      server.setAuth(auth);
      return http.postQueries(reqs);
    },
    postMutations: (mutations) => http.postMutations(mutations),
    abortPending: () => http.abortPending(),
    dispose: () => http.dispose(),
  };
}

function mutationEnvFromArgs(args: BuildHarnessClientArgs): () => MutationEnv {
  return () => ({
    actorId: args.actorId,
    deviceId: args.deviceId,
    accountId: args.auth.accountId,
    isAnon: args.auth.isAnon,
    now: () => new Date(args.now()),
    createId: args.createId,
    contentRules: UNRESTRICTED_CONTENT,
  });
}

function topicParts(args: BuildHarnessClientArgs) {
  return {
    ...(args.topicMap !== undefined ? { topicMap: args.topicMap } : {}),
    ...(args.defaultEntryChannel !== undefined
      ? { defaultEntryChannel: args.defaultEntryChannel }
      : {}),
  };
}

function openTab(
  args: BuildHarnessClientArgs,
  dbBundle: HarnessClientDbBundle
) {
  const { id, durableCrashPoints: crashPoints, faults } = args;
  const { announcing, ...tab } = dbBundle.tabs.open();
  if (crashPoints?.tracks(id) === true) {
    const raw = announcing(dbBundle.raw);
    const db = createSerialSqlClient(crashPoints.wrap(id, raw, dbBundle));
    return { ...tab, db };
  }
  const serial = announcing(dbBundle.serial);
  const db =
    crashPoints && faults
      ? crashPoints.wrap(id, serial, dbBundle, faults)
      : serial;
  return { ...tab, db };
}

async function connectEngine(
  args: BuildHarnessClientArgs,
  { db, onSavedByAnotherTab }: ReturnType<typeof openTab>,
  http: HarnessHttpClient,
  lifecycle: HarnessClientLifecycle
) {
  const getEnv = mutationEnvFromArgs(args);
  const engine = await createEngineFromParts({
    db,
    onSavedByAnotherTab,
    tables: args.tableRegistry,
    mutations: args.mutationRegistry,
    queries: args.queryRegistry,
    getEnv,
    deviceId: args.deviceId,
    actorId: args.actorId,
    http,
    lifecycle,
    now: args.now,
    random: args.random,
    timers: args.timers,
    createId: args.createId,
    createPubSub: args.createPubSub,
    sessionQuery: args.sessionQuery,
    ...(args.alsoOpen === undefined ? {} : { alsoOpen: args.alsoOpen }),
    rowImageFanout: args.rowImageFanout !== false,
    bufferOutboundLive: args.bufferOutboundLive === true,
    atAppPace: args.atAppPace === true,
    ...(args.createPushChannels !== undefined
      ? { createPushChannels: args.createPushChannels }
      : {}),
    ...topicParts(args),
    ...(args.authControl !== undefined
      ? { authControl: args.authControl }
      : {}),
    ...(args.schemaEpoch !== undefined
      ? { schemaEpoch: args.schemaEpoch }
      : {}),
    onLocalMigratePhase: async (phase) => {
      if (
        phase === 'afterCacheWipe' &&
        args.faults?.takeCrash(args.id, 'onNextEngineOpenAfterCacheWipe') ===
          true
      ) {
        throw new Error('harness: crash during epoch migrate after cache wipe');
      }
    },
  });
  const mutationClient = createMutationSide({
    mutations: args.mutationRegistry,
    getEnv,
    deviceId: args.deviceId,
    createId: args.createId,
    lifecycle,
    engine,
  });
  await engine.connect();
  return { engine, mutationClient };
}

export async function buildHarnessClient(
  args: BuildHarnessClientArgs
): Promise<HarnessClient> {
  const dbBundle = args.existingDb ?? (await openMemoryDb(args));
  const tab = openTab(args, dbBundle);
  const lifecycle = createControllableLifecycle({
    foreground: true,
    online: true,
  });
  const http = wireHttp(args.http, args.server, args.auth);
  let connected: Awaited<ReturnType<typeof connectEngine>>;
  try {
    connected = await connectEngine(args, tab, http, lifecycle);
  } catch (error) {
    tab.close();
    throw error;
  }
  const { engine, mutationClient } = connected;
  const base = {
    id: args.id,
    actorId: args.actorId,
    deviceId: args.deviceId,
    db: tab.db,
    dbBundle,
    engine,
    lifecycle,
    mutationClient,
    mutate: <A>(m: Mutation<A>, a: A) => mutationClient.mutate(m, a),
    http,
    pubsubRemakeCount: args.pubsubRemakeCount,
    subscribedTopics: args.subscribedTopics,
    dispose: async (opts?: { readonly keepDb?: boolean }) => {
      tab.close();
      http.dispose();
      await engine.disconnect();
      if (opts?.keepDb === true) return;
      await dbBundle.raw.disconnect();
    },
  };
  return decorateHarnessClient(base);
}
