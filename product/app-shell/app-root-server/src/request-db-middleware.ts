import type { DesiredClientConfig } from '@product/app-config-server/ensure-client-config-materialized';
import { EnsureClientConfigMaterialized } from '@product/app-config-server/ensure-client-config-materialized';
import type { DeploymentProtection } from '@product/app-root-shared/env';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import { ApiSecretName } from '@product/app-root-shared/secret-names';
import { wrapSqlClientForObservability } from '@product/app-root-shared/wrap-sql-client';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import { appAuth } from '@product/auth-shared/auth-context';
import { SessionAuth } from '@product/auth-shared/session-middleware';
import type { AuthContext } from '@product/auth-shared/types';
import { assertNonProdDatabaseUrl } from '@product/infra-storage-shared/database-url-policy';
import type { OpenSqlClient } from '@product/app-module-shared/sync';
import { assert } from '@platform/assert-shared/singleton';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type { HttpClient } from '@platform/http-client-shared/types';
import { KvImplPostgres } from '@platform/kv-postgres-shared/impl-postgres';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { ATTR } from '@platform/observability-shared/attributes';
import { bindIdentity } from '@platform/observability-shared/identity-scope';
import { withSpan } from '@platform/observability-shared/span';
import { withRememberedOutboxEvents } from '@platform/outbox-shared/remembered-events';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { SecretStore } from '@platform/secret-store-shared/interface';
import {
  retryingConflicts,
  timerBackoff,
} from '@platform/sql-client-shared/conflict-retry';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import { queryBatchSize } from '@platform/sync-engine-server/parse-batch-body';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { MiddlewareHandler } from 'hono';
import { BUG_REPORTER_TRUST_PATH } from './bug-reporter-trust-path';
import { notifyClientConfigChannels } from './notify-client-config-channels';

const DB_URL_CACHE_TTL_MS = 60_000;
const resolvedDbUrlCache = new WeakMap<
  SecretStore,
  { readonly url: string; readonly expiresAt: number }
>();

async function resolveRequestDatabaseUrl(
  secretStore: SecretStore,
  nowMs: number,
  databaseUrlOverride?: string | null
): Promise<string> {
  const override = databaseUrlOverride?.trim();
  if (override !== undefined && override !== null && override.length > 0) {
    return override;
  }
  const cached = resolvedDbUrlCache.get(secretStore);
  if (cached !== undefined && cached.expiresAt > nowMs) {
    return cached.url;
  }
  const value = (
    await secretStore.getRequired(ApiSecretName.dbUrl)
  ).readSecretValue();
  if (value.length > 0) {
    resolvedDbUrlCache.set(secretStore, {
      url: value,
      expiresAt: nowMs + DB_URL_CACHE_TTL_MS,
    });
  }
  return value;
}

type PolicyLatch = { checked: boolean };

async function ensureNonProductionDatabasePolicy(
  databaseUrl: string,
  protection: DeploymentProtection,
  latch: PolicyLatch
): Promise<void> {
  if (protection === 'production') return;
  if (latch.checked) return;
  await assertNonProdDatabaseUrl(databaseUrl, {
    surface: 'api-worker',
    protection,
  });
  latch.checked = true;
}

export type RequestDbMiddlewareOptions = {
  readonly objectStore: ObjectStore;
  readonly authServer: AuthServerPort;
  readonly apiUrlOverride?: string | null | undefined;
  readonly databaseUrlOverride?: string | null | undefined;
  readonly protection: DeploymentProtection;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly random: () => number;
  readonly http: HttpClient;
  readonly createId: CreateId;
  readonly desiredClientConfig: DesiredClientConfig | null;
  readonly openSqlClient: OpenSqlClient;
  readonly pubsub?: PubSub | undefined;
  readonly skipDatabaseUrlPolicy?: boolean;
  readonly authorizeSession?: (ctx: {
    readonly db: SqlClient;
    readonly accountId: string | null;
    readonly deviceId: string;
    readonly nowMs: number;
    readonly synthetic?: boolean;
  }) => Promise<void>;
};

type ClientConfigLatch = { done: boolean };

class ObservedSessionAuth extends SessionAuth {
  override async resolveAuthContext(
    db: SqlClient,
    request: Request,
    prefetch = false
  ): Promise<Readonly<Record<string, unknown>>> {
    const context = await super.resolveAuthContext(db, request, prefetch);
    const auth = appAuth(context);
    if (auth !== null) {
      bindIdentity({
        userId: auth.accountId ?? auth.myId,
        deviceId: auth.deviceId,
      });
    }
    return context;
  }
}

type AttachRequestDatabaseArgs = {
  readonly c: Parameters<MiddlewareHandler<ApiHonoEnv<AuthContext>>>[0];
  readonly next: Parameters<MiddlewareHandler<ApiHonoEnv<AuthContext>>>[1];
  readonly secretStore: SecretStore;
  readonly options: RequestDbMiddlewareOptions;
  readonly clientConfigLatch: ClientConfigLatch;
};

type RequestConnections = NonNullable<Parameters<OpenSqlClient>[0]>;

async function openObservedSqlClient(
  openSqlClient: OpenSqlClient,
  connections?: RequestConnections
): Promise<SqlClient> {
  return withSpan('db.open', () => openSqlClient(connections), {
    [ATTR.DB_SYSTEM_NAME]: 'postgresql',
    [ATTR.CODE_FILE_PATH]:
      'product/app-shell/app-root-server/src/request-db-middleware.ts',
    [ATTR.CODE_FUNCTION_NAME]: 'openObservedSqlClient',
  });
}

async function materializeClientConfigIfNeeded(
  sqlClient: SqlClient,
  options: RequestDbMiddlewareOptions,
  latch: ClientConfigLatch
): Promise<void> {
  if (latch.done || options.desiredClientConfig === null) return;
  const result = await new EnsureClientConfigMaterialized(
    sqlClient,
    options.clock
  ).execute(options.desiredClientConfig);
  latch.done = true;
  if (result.updated) {
    await notifyClientConfigChannels(
      'client-config-materialize',
      options.pubsub
    );
  }
}

async function openRequestSqlClient(
  options: RequestDbMiddlewareOptions,
  connections?: RequestConnections
): Promise<SqlClient> {
  const raw = await openObservedSqlClient(options.openSqlClient, connections);
  return attachRequestReadScope(
    wrapSqlClientForObservability(
      retryingConflicts(
        raw,
        timerBackoff({
          setTimeout: (fn, ms) => options.timers.setTimeout(fn, ms),
          random: options.random,
        })
      )
    )
  );
}

function createSessionAuth(
  options: RequestDbMiddlewareOptions
): ObservedSessionAuth {
  return new ObservedSessionAuth(
    options.authServer,
    {
      clock: options.clock,
      createId: options.createId,
    },
    async (db, auth) =>
      options.authorizeSession?.({
        db,
        accountId: auth.accountId,
        deviceId: auth.deviceId,
        nowMs: options.clock.now(),
        ...(auth.synthetic === undefined ? {} : { synthetic: auth.synthetic }),
      })
  );
}

async function disconnectRequestSqlClient(sqlClient: SqlClient): Promise<void> {
  try {
    await sqlClient.disconnect();
  } catch (error: unknown) {
    await withSpan('db.disconnect', () => Promise.reject(error), {
      [ATTR.DB_SYSTEM_NAME]: 'postgresql',
      [ATTR.CODE_FILE_PATH]:
        'product/app-shell/app-root-server/src/request-db-middleware.ts',
      [ATTR.CODE_FUNCTION_NAME]: 'disconnect',
    }).catch(() => undefined);
  }
}

const READINESS_PATH = '/api/health/ready';
const QUERY_PATH = '/api/query';
export const QUERY_DB_OPEN_HEDGE_AFTER_MS = 50;
const QUERY_BATCH_DATABASE_CONNECTIONS = 3;
const LARGE_QUERY_BATCH_DATABASE_CONNECTIONS = 4;
const LARGE_QUERY_BATCH_MIN = 35;
const SMALL_QUERY_BATCH_DATABASE_CONNECTIONS = 2;
const SMALL_QUERY_BATCH_MAX = 6;

export function queryBatchConnectionCount(
  batchSize: number | undefined
): number {
  if (batchSize === undefined) return QUERY_BATCH_DATABASE_CONNECTIONS;
  if (batchSize <= 1) return 1;
  if (batchSize <= SMALL_QUERY_BATCH_MAX) {
    return SMALL_QUERY_BATCH_DATABASE_CONNECTIONS;
  }
  if (batchSize >= LARGE_QUERY_BATCH_MIN) {
    return LARGE_QUERY_BATCH_DATABASE_CONNECTIONS;
  }
  return QUERY_BATCH_DATABASE_CONNECTIONS;
}
const MUTATIONS_PATH = '/api/mutations';
const BLOBS_PATH = '/api/blobs';
const PUBSUB_PATH = '/api/pubsub';
const ROOM_PATH = '/api/room';
const ROOM_TICKET_PATH = '/api/room/ticket';
const AUTH_SESSION_PATH = '/api/auth/session';
const IDENTITY_ANON_ENSURE_PATH = '/api/identity/anon/ensure';
const IDENTITY_REFRESH_PATH = '/api/identity/refresh';

function isBlobsPath(pathname: string): boolean {
  return pathname === BLOBS_PATH || pathname.startsWith(`${BLOBS_PATH}/`);
}

function defersClientConfigMaterialization(
  pathname: string,
  waitUntil: WaitUntil | undefined
): boolean {
  if (waitUntil === undefined) return false;
  return (
    pathname === MUTATIONS_PATH ||
    pathname === QUERY_PATH ||
    pathname === ROOM_PATH ||
    pathname === ROOM_TICKET_PATH ||
    isBlobsPath(pathname)
  );
}

function skipsClientConfigMaterialization(
  pathname: string,
  defer: boolean
): boolean {
  return (
    defer ||
    pathname === READINESS_PATH ||
    pathname === MUTATIONS_PATH ||
    pathname.startsWith('/api/auth/') ||
    pathname.startsWith('/api/identity/')
  );
}

const SINGLE_CONNECTION_PATHS: ReadonlySet<string> = new Set([
  READINESS_PATH,
  MUTATIONS_PATH,
  ROOM_PATH,
  ROOM_TICKET_PATH,
  AUTH_SESSION_PATH,
  IDENTITY_ANON_ENSURE_PATH,
  BUG_REPORTER_TRUST_PATH,
]);

async function requestConnections(
  request: Request,
  clientConfigMaterialized: boolean
): Promise<RequestConnections | undefined> {
  const { pathname } = new URL(request.url);
  if (SINGLE_CONNECTION_PATHS.has(pathname)) {
    return { connections: 1 };
  }
  if (pathname === PUBSUB_PATH) {
    return clientConfigMaterialized
      ? { connections: 2, expectedReads: 1 }
      : { connections: 1 };
  }
  if (pathname === IDENTITY_REFRESH_PATH) {
    return { connections: 2, expectedReads: 1 };
  }
  if (pathname !== QUERY_PATH) return undefined;
  const expectedReads = await queryBatchSize(request);
  if (expectedReads === undefined) {
    return {
      connections: QUERY_BATCH_DATABASE_CONNECTIONS,
      hedgeOpenAfterMs: QUERY_DB_OPEN_HEDGE_AFTER_MS,
    };
  }
  if (expectedReads <= 1) {
    return {
      connections: 1,
      hedgeOpenAfterMs: QUERY_DB_OPEN_HEDGE_AFTER_MS,
    };
  }
  if (expectedReads <= SMALL_QUERY_BATCH_MAX) {
    return {
      connections: SMALL_QUERY_BATCH_DATABASE_CONNECTIONS,
      expectedReads: 1,
      hedgeOpenAfterMs: QUERY_DB_OPEN_HEDGE_AFTER_MS,
    };
  }
  return {
    connections: queryBatchConnectionCount(expectedReads),
    expectedReads,
    hedgeOpenAfterMs: QUERY_DB_OPEN_HEDGE_AFTER_MS,
  };
}

type WaitUntil = (work: Promise<unknown>) => void;

function requestWaitUntil(
  c: AttachRequestDatabaseArgs['c']
): WaitUntil | undefined {
  try {
    const background = c.executionCtx;
    return (work) => background.waitUntil(work);
  } catch {
    return undefined;
  }
}

function afterResponseWork() {
  const started: Promise<PromiseSettledResult<void>[]>[] = [];
  const deferred: (() => Promise<void>)[] = [];
  return {
    start: (work: () => Promise<void>): void => {
      started.push(Promise.allSettled([work()]));
    },
    defer: (work: () => Promise<void>): void => {
      deferred.push(work);
    },
    settled: async (): Promise<void> => {
      const first = await Promise.all(started);
      const later = await Promise.all(
        deferred.map((work) => Promise.allSettled([(async () => work())()]))
      );
      for (const [outcome] of [...first, ...later])
        if (outcome?.status === 'rejected') throw outcome.reason;
    },
  };
}

async function releaseRequestSqlClient(
  waitUntil: WaitUntil | undefined,
  sqlClient: SqlClient,
  followOns: ReturnType<typeof afterResponseWork>
): Promise<void> {
  const closing = followOns
    .settled()
    .finally(() => disconnectRequestSqlClient(sqlClient));
  if (waitUntil === undefined) {
    await closing;
    return;
  }
  waitUntil(closing);
}

function deferClientConfigIfNeeded(args: {
  readonly defer: boolean;
  readonly sqlClient: SqlClient;
  readonly options: RequestDbMiddlewareOptions;
  readonly clientConfigLatch: ClientConfigLatch;
  readonly followOns: ReturnType<typeof afterResponseWork>;
}): void {
  if (
    !args.defer ||
    args.clientConfigLatch.done ||
    args.options.desiredClientConfig === null
  ) {
    return;
  }
  args.followOns.defer(() =>
    materializeClientConfigIfNeeded(
      args.sqlClient,
      args.options,
      args.clientConfigLatch
    )
  );
}

function buildRequestStore(args: {
  readonly options: RequestDbMiddlewareOptions;
  readonly secretStore: SecretStore;
  readonly sqlClient: SqlClient;
  readonly sessionAuth: ObservedSessionAuth;
  readonly waitUntil: WaitUntil | undefined;
  readonly followOns: ReturnType<typeof afterResponseWork>;
}) {
  const { options, secretStore, sqlClient, sessionAuth, waitUntil, followOns } =
    args;
  return {
    objectStore: options.objectStore,
    http: options.http,
    sqlClient,
    sessionAuth,
    kv: new KvImplPostgres(sqlClient, options.clock.now),
    secretStore,
    clock: options.clock,
    timers: options.timers,
    createId: options.createId,
    ...(options.pubsub === undefined ? {} : { pubsub: options.pubsub }),
    ...(waitUntil === undefined ? {} : { afterResponse: followOns.start }),
    openFreshSqlClient: () => openRequestSqlClient(options, { connections: 1 }),
  };
}

async function attachRequestDatabase(
  args: AttachRequestDatabaseArgs
): Promise<Response | void> {
  const { c, next, options, secretStore, clientConfigLatch } = args;
  const { pathname } = new URL(c.req.url);
  const waitUntil = requestWaitUntil(c);
  const deferConfig = defersClientConfigMaterialization(pathname, waitUntil);
  const skipConfig = skipsClientConfigMaterialization(pathname, deferConfig);
  const sqlClient = await openRequestSqlClient(
    options,
    await requestConnections(
      c.req.raw,
      clientConfigLatch.done || options.desiredClientConfig === null
    )
  );
  const sessionAuth = createSessionAuth(options);
  const followOns = afterResponseWork();
  const store = buildRequestStore({
    options,
    secretStore,
    sqlClient,
    sessionAuth,
    waitUntil,
    followOns,
  });
  return await withRememberedOutboxEvents(() =>
    apiRequestAsyncLocalStorage.run(store, async () => {
      c.set('sqlClient', sqlClient);
      c.set('sessionAuth', sessionAuth);
      c.set('authServer', options.authServer);
      try {
        if (!skipConfig) {
          await materializeClientConfigIfNeeded(
            sqlClient,
            options,
            clientConfigLatch
          );
        }
        const response = await next();
        deferClientConfigIfNeeded({
          defer: deferConfig,
          sqlClient,
          options,
          clientConfigLatch,
          followOns,
        });
        return response;
      } finally {
        await releaseRequestSqlClient(waitUntil, sqlClient, followOns);
      }
    })
  );
}

export function createRequestDbMiddleware(
  secretStore: SecretStore,
  options: RequestDbMiddlewareOptions
): MiddlewareHandler<ApiHonoEnv<AuthContext>> {
  const { databaseUrlOverride = null, protection } = options;
  const policyLatch: PolicyLatch = { checked: false };
  const clientConfigLatch: ClientConfigLatch = { done: false };
  const skipDatabasePolicy = options.skipDatabaseUrlPolicy === true;
  return async (c, next) => {
    const path = new URL(c.req.url).pathname;
    if (
      path === '/api/health' ||
      path === '/api/pubsub/health' ||
      (path === '/api/auth/providers' && c.req.method === 'GET') ||
      /^\/api\/observability\/v1\/(traces|logs|metrics)$/.test(path)
    ) {
      return next();
    }
    if (!skipDatabasePolicy) {
      const dbUrl = await resolveRequestDatabaseUrl(
        secretStore,
        options.clock.now(),
        databaseUrlOverride
      );
      assert.nonEmptyString(dbUrl, 'DATABASE_URL must be a non-empty string');
      await ensureNonProductionDatabasePolicy(dbUrl, protection, policyLatch);
    }
    return attachRequestDatabase({
      c,
      next,
      secretStore,
      options,
      clientConfigLatch,
    });
  };
}
