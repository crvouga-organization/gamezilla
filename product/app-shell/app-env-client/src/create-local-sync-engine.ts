import { deferredModule } from '@platform/async-shared/deferred';
import { webTabLocks } from '@platform/browser-client/web-tab-locks';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { wallWebAppLifecycle } from '@platform/device-client/wall-web-device';
import type { NetworkStatePort } from '@platform/device-shared/network-state';
import { createLogger } from '@platform/logger-shared/logger';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { WebSqlClient } from '@platform/sql-client-sqlite-web-client/web-sql-client';
import { createLocalSyncEngine } from '@platform/sync-engine-client/create-local-sync-engine';
import { registerMergeProgram } from '@platform/sync-engine-client/merge-preparation';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import type {
  GetFreshAuthToken,
  SyncClientAuth,
} from '@platform/sync-engine-client/sync-http-client';
import { SyncApiAuthError } from '@platform/sync-engine-client/sync-http-client';
import { prewarmSpecs } from '@platform/sync-engine-results-shared/session-queries';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';
import type { CreateId, Random } from '@platform/uuid-shared/create-id';
import type { ComposedSubs } from '@product/app-module-shared/compose';
import type {
  ChannelsCtx,
  OpenSqlClient,
} from '@product/app-module-shared/sync';
import { defaultEntryChannel } from '@product/app-module-shared/sync';
import {
  createAppSyncLifecycle,
  type DisposableAppLifecycle,
} from '@product/app-root-shared/app-sync-lifecycle';
import {
  pubsubUrlHolderFor,
  releasePubSubUrlForDatabase,
} from '@product/app-root-shared/pubsub-url-holder';
import type {
  SyncLeasePort,
  SyncOwnerLease,
} from '@product/app-root-shared/sync-lease-port';
import { tryAcquireSyncOwnerLease } from '@product/app-root-shared/sync-owner-lock';
import { localSyncActor } from '@product/auth-shared/auth-context';
import type { ConfigService } from '@product/auth-shared/config-service-types';
import type { ModerationRules } from '@product/moderation-shared/moderation-rules';
import { traceBrowserStartup } from './browser-boundaries';
import {
  appHeldTopicProgram,
  type ClientPubSubArgs,
  readPubSubUrlFromLocalDb,
  sessionPubSubCredentials,
} from './create-client-pubsub';
import { initializeWithOwnerHandoff } from './initialize-with-owner-handoff';
import { openMainSqlClient } from './open-main-sql-client';
import type { SyncApiFetch } from './sync-api';
import {
  appBlobTransport,
  postAppQueries,
  postMutationBatch,
  primeAppReads,
  primeAppWrites,
} from './sync-api';
import { keepWritePermissionWarm } from './write-permission';

export type CreateAppLocalSyncEngineArgs = {
  readonly loadApp: () => Promise<ComposedSubs>;
  readonly config: ConfigService;
  readonly fetchFn: SyncApiFetch;
  readonly userId: string;
  readonly databaseName: string;
  readonly getFreshAuthToken: GetFreshAuthToken;
  readonly auth: SyncClientAuth;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly createId: CreateId;
  readonly random: Random;
  readonly network: NetworkStatePort;
  readonly lifecycle?: AppLifecycle | undefined;
  readonly moderation: ModerationRules;
  readonly mutationRegistry?: MutationRegistry | undefined;
  readonly useAppReplay?: boolean;
  readonly loadMutationRegistry?: (() => Promise<MutationRegistry>) | undefined;
  readonly openSqlClient?: OpenSqlClient | undefined;
  readonly syncLease?: SyncLeasePort | undefined;
  readonly createPubSub: (args: ClientPubSubArgs) => PubSub | null;
  readonly canSubscribe?:
    | ((topic: Topic, ctx: ChannelsCtx) => boolean)
    | undefined;
  readonly waitUntilAvailable?:
    | ((signal?: AbortSignal | null) => Promise<void>)
    | undefined;
};

export type CreateAppLocalSyncEnginePoolArgs = Omit<
  CreateAppLocalSyncEngineArgs,
  'mutationRegistry' | 'loadMutationRegistry' | 'useAppReplay'
>;

declare const __SQLITE_TRANSACTION_PROGRAM__: string | undefined;
function mutationEnv(args: CreateAppLocalSyncEngineArgs, app: ComposedSubs) {
  const env = {
    ...localSyncActor({
      accountId: args.auth.getAccountId(),
      deviceId: args.auth.getDeviceId() ?? '',
      userId: args.userId,
      sessionToken: args.auth.getSessionToken(),
    }),
    now: () => new Date(args.clock.now()),
    createId: args.createId,
    contentRules: args.moderation.current(),
    turnGames: app.turnGames,
  };
  if (
    typeof __SQLITE_TRANSACTION_PROGRAM__ === 'string' &&
    args.useAppReplay &&
    args.mutationRegistry === undefined &&
    'sqliteReplay' in app.mutations &&
    app.mutations.sqliteReplay === true
  ) {
    registerMergeProgram(
      env,
      __SQLITE_TRANSACTION_PROGRAM__,
      app.turnGames.games.length > 0
    );
  }
  return env;
}

function sessionQuerySpecs(
  args: CreateAppLocalSyncEngineArgs,
  app: ComposedSubs
) {
  return [
    ...app.sessionQueries.map((name) => ({ name, params: {} })),
    ...prewarmSpecs(app.queries, {
      actorId: mutationEnv(args, app).actorId,
    }),
  ];
}

function createMembershipChannels(args: {
  readonly auth: SyncClientAuth;
  readonly userId: string;
}): {
  readonly getChannelsCtx: () => ChannelsCtx;
  readonly onBindTopicRefresh: (refresh: () => void) => void;
} {
  return {
    onBindTopicRefresh: (_refresh) => undefined,
    getChannelsCtx: () => ({
      actorId: args.auth.getAccountId() ?? args.userId,
    }),
  };
}

function pushOptions(
  args: CreateAppLocalSyncEngineArgs,
  app: ComposedSubs,
  pushCtx: ReturnType<typeof createMembershipChannels>,
  pubsubUrlHolder: { url: string | null }
) {
  return {
    push: {
      queryRegistry: app.queries,
      createPubSub: () => {
        const url = pubsubUrlHolder.url?.trim() ?? '';
        return args.createPubSub({
          url,
          credentials: sessionPubSubCredentials({
            auth: args.auth,
            getFreshAuthToken: args.getFreshAuthToken,
          }),
          timers: args.timers,
          random: args.random,
          logger: createLogger({ name: 'pubsub', now: args.clock.now }),
        });
      },
      getChannelsCtx: pushCtx.getChannelsCtx,
      onBindTopicRefresh: pushCtx.onBindTopicRefresh,
      rowImageFanout: true,
      topicMap: app.topicMap,
      heldTopicProgram: appHeldTopicProgram(
        app,
        typeof __SQLITE_TRANSACTION_PROGRAM__ === 'string'
          ? __SQLITE_TRANSACTION_PROGRAM__
          : undefined,
        args.canSubscribe
      ),
      defaultEntryChannel,
      ...(args.canSubscribe !== undefined
        ? { canSubscribe: args.canSubscribe }
        : {}),
    },
  };
}

async function openAppLocalDb(
  args: CreateAppLocalSyncEngineArgs
): Promise<SqlClient> {
  if (
    args.openSqlClient === undefined &&
    args.databaseName.startsWith('harness_')
  ) {
    throw new Error(
      `createAppLocalSyncEngine: refusing OPFS open for harness database "${args.databaseName}" — inject openSqlClient`
    );
  }
  if (args.openSqlClient === undefined) {
    return openMainSqlClient(
      args.userId,
      args.timers,
      createLogger({ name: 'sqlite-web', now: args.clock.now })
    );
  }
  return args.openSqlClient({
    userId: args.userId,
    databaseName: args.databaseName,
  });
}

type ResettableSqlClient = SqlClient & Pick<WebSqlClient, 'resetDatabase'>;

type ChangeNotifyingSqlClient = SqlClient & Pick<WebSqlClient, 'onChanged'>;

function isResettableSqlClient(db: SqlClient): db is ResettableSqlClient {
  return 'resetDatabase' in db && typeof db.resetDatabase === 'function';
}

function isChangeNotifyingSqlClient(
  db: SqlClient
): db is ChangeNotifyingSqlClient {
  return 'onChanged' in db && typeof db.onChanged === 'function';
}

async function deleteEngineDatabase(
  args: CreateAppLocalSyncEngineArgs,
  db: SqlClient
): Promise<void> {
  if (isResettableSqlClient(db)) {
    await db.resetDatabase();
    return;
  }
  throw new Error(
    `createAppLocalSyncEngine: database "${args.databaseName}" cannot be reset (no resetDatabase on client)`
  );
}

function webChangeBridge(db: SqlClient) {
  if (!isChangeNotifyingSqlClient(db)) return {};
  const onChanged = db.onChanged;
  return {
    subscribeExternalDbChanged: (listener: () => void) =>
      onChanged(() => {
        listener();
      }),
  };
}

function schemaOptions(app: ComposedSubs, db: SqlClient) {
  return {
    domainSchema: app.schema,
    ownerProgram:
      typeof __SQLITE_TRANSACTION_PROGRAM__ === 'string' &&
      isChangeNotifyingSqlClient(db) &&
      'sqliteSchema' in app.mutations &&
      app.mutations.sqliteSchema === app.schema &&
      'sqliteCache' in app.mutations &&
      app.mutations.sqliteCache === app.tableNames,
    cacheTableNames: app.tableNames,
  };
}

function buildEngine(params: {
  readonly args: CreateAppLocalSyncEngineArgs;
  readonly app: ComposedSubs;
  readonly db: SqlClient;
  readonly isOwner: boolean;
  readonly handedOver?: Promise<void> | undefined;
  readonly lifecycle: EngineLifecycle;
}): Promise<SyncEngine> {
  const { args, app, db, isOwner, handedOver, lifecycle } = params;
  const pushCtx = createMembershipChannels({
    auth: args.auth,
    userId: args.userId,
  });
  const pubsubUrlHolder = pubsubUrlHolderFor(args.databaseName);
  return createLocalSyncEngine({
    db,
    localSchema: schemaOptions(app, db),
    ...(args.mutationRegistry !== undefined
      ? { mutationRegistry: args.mutationRegistry }
      : { loadMutationRegistry: args.loadMutationRegistry }),
    ...(app.surfacedMutationNames !== undefined
      ? { surfacedMutationNames: app.surfacedMutationNames }
      : {}),
    getMutationEnv: () => mutationEnv(args, app),
    getClientId: () => args.auth.getDeviceId() ?? args.databaseName,
    queryRegistry: app.queries,
    sessionQueries: sessionQuerySpecs(args, app),
    postQueries: (requests) => postAppQueries({ ...args, requests }),
    postMutations: (mutations) => postMutationBatch({ ...args, mutations }),
    blobs: appBlobTransport(args),
    isAuthRevoked: (error) =>
      error instanceof SyncApiAuthError && error.reason === 'revoked',
    deleteDatabase: () => deleteEngineDatabase(args, db),
    lifecycle,
    now: args.clock.now,
    timers: args.timers,
    createId: args.createId,
    enableMutationUpload: isOwner,
    ...(handedOver === undefined
      ? {}
      : {
          uploadsHandedOver: handedOver.then(async () => {
            lifecycle.warmWrites(true);
            pubsubUrlHolder.url = await readPubSubUrl(db);
          }),
        }),
    ...(args.waitUntilAvailable !== undefined
      ? { waitUntilAvailable: args.waitUntilAvailable }
      : {}),
    ...webChangeBridge(db),
    ...(isOwner || handedOver !== undefined
      ? pushOptions(args, app, pushCtx, pubsubUrlHolder)
      : {}),
  });
}

async function acquireSyncLease(args: CreateAppLocalSyncEngineArgs) {
  if (args.syncLease !== undefined) {
    return args.syncLease.acquire(args.databaseName);
  }
  return tryAcquireSyncOwnerLease(webTabLocks(), args.databaseName);
}

async function readPubSubUrl(db: SqlClient): Promise<string | null> {
  try {
    return await readPubSubUrlFromLocalDb(db);
  } catch {
    return null;
  }
}

const UNUSABLE_DEVICE_DATA =
  /SQLITE_(?:CORRUPT|NOTADB)|disk image is malformed|file is not a database/iu;

function isUnusableDeviceData(error: unknown): boolean {
  return error instanceof Error && UNUSABLE_DEVICE_DATA.test(error.message);
}

const DISPOSABLE_SQLITE = deferredModule(
  () => import('@platform/sql-client-sqlite-shared/impl-emulates-sqlite')
);

async function openDisposableSqlClient(
  args: CreateAppLocalSyncEngineArgs,
  reason: unknown
): Promise<SqlClient> {
  createLogger({ name: 'local-database', now: args.clock.now }).warn(
    'device data is unusable: opening on a disposable database',
    { error: reason instanceof Error ? reason.message : String(reason) }
  );
  const { SqlClientImplEmulatesSqlite } = await DISPOSABLE_SQLITE.load();
  const client = SqlClientImplEmulatesSqlite.open();
  await client.connect();
  return client;
}

type OpenedEngine = { readonly engine: SyncEngine; readonly db: SqlClient };

type EngineLifecycle = DisposableAppLifecycle & {
  readonly warmWrites: (isOwner: boolean) => void;
};

function engineLifecycle(args: CreateAppLocalSyncEngineArgs): EngineLifecycle {
  const lifecycle = createAppSyncLifecycle(
    args.network,
    args.lifecycle ??
      (typeof window === 'undefined' ? undefined : wallWebAppLifecycle())
  );
  const stopReads = keepWritePermissionWarm({
    prime: () => primeAppReads(args),
    timers: args.timers,
    lifecycle,
    askImmediately: false,
  });
  let stopWrites: (() => void) | undefined;
  const warmWrites = (owner: boolean): void => {
    if (!owner || stopWrites !== undefined) return;
    stopWrites = keepWritePermissionWarm({
      prime: () => primeAppWrites(args),
      timers: args.timers,
      lifecycle,
    });
  };
  return {
    isForeground: () => lifecycle.isForeground(),
    isOnline: () => lifecycle.isOnline(),
    subscribe: (cb) => lifecycle.subscribe(cb),
    warmWrites,
    dispose: () => {
      stopReads();
      stopWrites?.();
      stopWrites = undefined;
      lifecycle.dispose();
    },
  };
}

type DurableOpen = {
  readonly result: PromiseSettledResult<SqlClient>;
  readonly held: { db?: SqlClient | undefined };
  readonly lease: SyncOwnerLease;
};

async function buildOnUsableDb(
  args: CreateAppLocalSyncEngineArgs,
  app: ComposedSubs,
  durable: DurableOpen,
  lifecycle: EngineLifecycle
): Promise<OpenedEngine> {
  const { result, held } = durable;
  try {
    if (result.status === 'rejected') throw result.reason;
    const db = result.value;
    const engine = await traceBrowserStartup('db.migrate', () =>
      initializeWithOwnerHandoff(
        db,
        () =>
          buildEngine({
            args,
            app,
            db,
            isOwner: durable.lease.isOwner,
            handedOver: durable.lease.handedOver,
            lifecycle,
          }),
        () =>
          createLogger({ name: 'local-database', now: args.clock.now }).warn(
            'database owner exited during startup: reconnecting saved data'
          )
      )
    );
    return { engine, db };
  } catch (error: unknown) {
    if (!isUnusableDeviceData(error)) throw error;
    await held.db?.disconnect().catch(() => undefined);
    const db = await openDisposableSqlClient(args, error);
    held.db = db;
    lifecycle.warmWrites(true);
    return {
      engine: await buildEngine({ args, app, db, isOwner: true, lifecycle }),
      db,
    };
  }
}

function attachEngineTeardown(params: {
  readonly engine: SyncEngine;
  readonly db: SqlClient;
  readonly databaseName: string;
  readonly lifecycle: EngineLifecycle;
  readonly lease: Awaited<ReturnType<typeof acquireSyncLease>>;
}): SyncEngine {
  const { engine, db, databaseName, lifecycle, lease } = params;
  const disconnect = engine.disconnect.bind(engine);
  return {
    ...engine,
    ensurePush: () => {
      void readPubSubUrl(db).then((url) => {
        pubsubUrlHolderFor(databaseName).url = url;
        engine.ensurePush();
      });
    },
    disconnect: async () => {
      try {
        await disconnect();
      } finally {
        releasePubSubUrlForDatabase(databaseName);
        lifecycle.dispose();
        lease.release();
      }
    },
  };
}

export async function createAppLocalSyncEngine(
  args: CreateAppLocalSyncEngineArgs
): Promise<SyncEngine> {
  void primeAppReads(args);
  const lifecycle = engineLifecycle(args);
  let syncLease: Awaited<ReturnType<typeof acquireSyncLease>> | undefined;
  const held: { db?: SqlClient | undefined } = {};
  try {
    syncLease = await traceBrowserStartup('client.boot.lease', () =>
      acquireSyncLease(args)
    );
    lifecycle.warmWrites(syncLease.isOwner);
    const [appResult, dbResult, moderationResult] = await Promise.allSettled([
      traceBrowserStartup('client.boot.app', args.loadApp),
      openAppLocalDb(args),
      args.moderation.ready?.() ?? Promise.resolve(),
    ]);
    if (moderationResult.status === 'rejected') throw moderationResult.reason;
    if (dbResult.status === 'fulfilled') held.db = dbResult.value;
    else if (!isUnusableDeviceData(dbResult.reason)) throw dbResult.reason;
    if (appResult.status === 'rejected') throw appResult.reason;
    const { engine, db } = await buildOnUsableDb(
      args,
      appResult.value,
      { result: dbResult, held, lease: syncLease },
      lifecycle
    );
    pubsubUrlHolderFor(args.databaseName).url = await traceBrowserStartup(
      'client.boot.config',
      () => readPubSubUrl(db)
    );
    return attachEngineTeardown({
      engine,
      db,
      databaseName: args.databaseName,
      lifecycle,
      lease: syncLease,
    });
  } catch (error: unknown) {
    releasePubSubUrlForDatabase(args.databaseName);
    lifecycle.dispose();
    await held.db?.disconnect().catch(() => undefined);
    syncLease?.release();
    throw error;
  }
}
