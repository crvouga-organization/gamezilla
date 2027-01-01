import { SpanStatusCode } from '@opentelemetry/api';
import { ForbiddenError } from '@platform/assert-shared/forbidden-error';
import { assert } from '@platform/assert-shared/singleton';
import { ValidationError } from '@platform/assert-shared/validation-error';
import { createLogger } from '@platform/logger-shared/logger';
import { currentCorrelation } from '@platform/observability-shared/correlation';
import { activeSpan } from '@platform/observability-shared/span';
import type {
  HubMuxIdentity,
  HubMuxRebindOutcome,
} from '@platform/pubsub-websocket-server/hub-listen-only';
import type { AuthProvider } from '@platform/sign-in-shared/auth-provider-module';
import sql from '@platform/sql-shared/sql';
import type { ReleasedQuestion } from '@platform/sync-engine-results-shared/released-answers';
import { createMonotonicCheckpoint } from '@platform/sync-engine-shared/commit-checkpoint';
import { createCompanionAudioApp } from '@platform/tts-server/tts-routes';
import { isUuid } from '@platform/uuid-shared/uuid';
import type { DesiredClientConfig } from '@product/app-config-server/ensure-client-config-materialized';
import { DEFAULT_BILLING_GRACE_PERIOD_MS } from '@product/app-config-shared/client-config-defaults';
import type { FeatureFlagOverrides } from '@product/app-config-shared/feature-flags';
import type { ComposedSubs } from '@product/app-module-shared/compose';
import type { ComposedSubServers } from '@product/app-module-shared/compose-server';
import { setTopicFollowers } from '@product/app-pubsub-server/hub-routes';
import { setServerPubSub } from '@product/app-pubsub-server/server-pubsub';
import {
  API_PATH_PREFIX,
  createAuthProvider,
} from '@product/app-root-shared/auth-provider';
import {
  allowedCorsOriginsForServer,
  createApiCors,
} from '@product/app-root-shared/cors';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import type { ServerEnv } from '@product/app-root-shared/server-env';
import { registerChangedAuthUserConsumer } from '@product/auth-server/changed-auth-user-consumer';
import {
  recordReleasedProviderToken,
  registerProviderTokenRevocationConsumer,
} from '@product/auth-server/provider-token-revocation';
import { registerAccountDeletionConsumers } from '@product/auth-shared/account-deletion-consumers';
import { registerAuthRevocationPublisher } from '@product/auth-shared/account-privacy';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import {
  ANON_ID_HEADER,
  appAuth,
  sessionAccountId,
} from '@product/auth-shared/auth-context';
import { SessionAuth } from '@product/auth-shared/session-middleware';
import type { AuthContext } from '@product/auth-shared/types';
import { UnauthorizedError } from '@product/auth-shared/unauthorized-error';
import { permissionPolicyForAdmins } from '@product/permissions-shared/permission-policy';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import {
  buildAuthApiRoutes,
  createAuthRouteRevocationHandler,
} from './auth-api-routes';
import { mountBrowserTelemetryIngress } from './browser-telemetry-ingress';
import { createBugReporterTrustApp } from './bug-reporter-trust-route';
import { changedAuthUserOutbox } from './changed-auth-user-outbox';
import { createDoorbellApp } from './doorbell-route';
import { createExternalEventHost } from './external-event-host';
import { createHealthApp } from './health-route';
import { setOutboxConsumerRegistry } from './outbox-drain';
import { createPublicAnswersApp } from './public-answers-route';
import { createPubSubApp } from './pubsub-route';
import { createRequestDbMiddleware } from './request-db-middleware';
import {
  createRequestTelemetryMiddleware,
  takeRequestTraceId,
} from './request-telemetry';
import {
  createSaveAuthHintCache,
  type SaveAuthHintCache,
} from './resolve-save-auth';
import { createRoomApp } from './room-route';
import type { ServerHosts } from './server-hosts';
import { createServerHosts } from './server-hosts';
import { createSyncApp } from './sync-app';
import { registerTelemetryConsumers } from './telemetry-consumers';

function createAppLogger(env: ServerEnv) {
  return createLogger({ name: 'server:app', now: env.clock.now });
}

function isAssertionFailure(err: unknown): err is {
  message: string;
  context?: Record<string, unknown>;
} {
  return (
    err !== null &&
    typeof err === 'object' &&
    '__assertion_failure' in err &&
    'message' in err
  );
}

type ApiErrorContext = {
  req: { raw: Request };
  json: (body: { error: string; traceId?: string }, status: number) => Response;
};

function expectedApiError(err: unknown, c: ApiErrorContext): Response | null {
  if (err instanceof ForbiddenError) {
    return c.json({ error: err.message }, 403);
  }
  if (err instanceof UnauthorizedError) {
    return c.json({ error: err.message }, 401);
  }
  if (err instanceof ValidationError) {
    return c.json({ error: err.message }, 400);
  }
  if (err instanceof HTTPException) {
    return c.json({ error: err.message }, err.status);
  }
  return null;
}

function traceIdField(
  exposeTraceId: boolean,
  traceId: string | undefined
): { traceId?: string } {
  return exposeTraceId && traceId !== undefined ? { traceId } : {};
}

function recordAssertionFailure(
  err: { message: string; context?: Record<string, unknown> },
  log: ReturnType<typeof createAppLogger>
): void {
  activeSpan()?.recordException(new Error(err.message));
  log.error('assertion failure', {
    error: err.message,
    context: err.context,
  });
}

function recordHandlerError(
  err: unknown,
  log: ReturnType<typeof createAppLogger>
): string {
  const message = err instanceof Error ? err.message : 'Internal server error';
  const span = activeSpan();
  span?.recordException(err instanceof Error ? err : new Error(String(err)));
  span?.setStatus({ code: SpanStatusCode.ERROR, message });
  log.error('handler error', {
    error: err instanceof Error ? err.message : String(err),
  });
  return message;
}

function createApiErrorHandler(
  log: ReturnType<typeof createAppLogger>,
  exposeTraceId: boolean
) {
  return (err: unknown, c: ApiErrorContext) => {
    const requestTraceId = takeRequestTraceId(c.req.raw);
    const expected = expectedApiError(err, c);
    if (expected !== null) return expected;
    if (isAssertionFailure(err)) {
      recordAssertionFailure(err, log);
      return c.json(
        {
          error: 'Internal server error',
          ...traceIdField(exposeTraceId, requestTraceId),
        },
        500
      );
    }
    const message = recordHandlerError(err, log);
    const traceId = currentCorrelation().traceId ?? requestTraceId;
    return c.json(
      {
        error: exposeTraceId ? message : 'Internal server error',
        ...traceIdField(exposeTraceId, traceId),
      },
      500
    );
  };
}

function pubsubUrlForClientConfig(hasPublisher: boolean): string | null {
  return hasPublisher ? `${API_PATH_PREFIX}/pubsub` : null;
}

function buildDesiredClientConfig(args: {
  readonly auth: AuthProvider;
  readonly billingConfigured: boolean;
  readonly adminAccountIds: readonly string[];
  readonly featureFlags: FeatureFlagOverrides;
  readonly hasPublisher: boolean;
}): DesiredClientConfig {
  const { auth } = args;
  const pubsubUrl = pubsubUrlForClientConfig(args.hasPublisher);
  return {
    google: auth.signInMethods.includes('google'),
    apple: auth.signInMethods.includes('apple'),
    billing: args.billingConfigured,
    tts: true,
    googleWebClientId: null,
    pubsubUrl,
    kind: 'complete',
    permissionPolicy: permissionPolicyForAdmins(args.adminAccountIds),
    billingGracePeriodMs: DEFAULT_BILLING_GRACE_PERIOD_MS,
    featureFlags: args.featureFlags,
  };
}

function createSyncAppMount(params: {
  readonly env: ServerEnv;
  readonly app: ComposedSubs;
  readonly args: CreateServerArgs;
  readonly hosts: ServerHosts;
  readonly nextCheckpoint: () => string;
  readonly authHintCache: SaveAuthHintCache;
}) {
  const { env, app, args, hosts, nextCheckpoint, authHintCache } = params;
  return createSyncApp({
    app,
    outboxConsumers: args.servers.outboxConsumers,
    authorizeServerMutation: args.servers.authorizeMutation,
    queryRunners: args.servers.queryRunners,
    executors: args.servers.mutationExecutors,
    timers: env.timers,
    hosts,
    ...(env.events === null ? {} : { pubsub: env.events }),
    ...(args.rooms === undefined ? {} : { rooms: args.rooms }),
    now: () => env.clock.now(),
    createId: env.createId,
    nextCheckpoint,
    moderation: env.moderation,
    authHintCache,
    ...(env.protection === 'production' ? {} : { strictQueryLimits: true }),
  });
}

function mountAuthHandler(
  shell: Hono<ApiHonoEnv<AuthContext>>,
  args: {
    readonly auth: AuthProvider;
    readonly env: Pick<ServerEnv, 'clock' | 'events'>;
    readonly authHintCache: SaveAuthHintCache;
  }
): void {
  const { auth, env, authHintCache } = args;
  const handler = auth.handler;
  if (handler === undefined) return;
  shell.all(
    `${handler.pathPrefix}/*`,
    createAuthRouteRevocationHandler({
      handler,
      pathPrefix: handler.pathPrefix,
      env,
      authHintCache,
    })
  );
}

function mountSubRouters(
  shell: Hono<ApiHonoEnv<AuthContext>>,
  args: {
    readonly env: ServerEnv;
    readonly auth: AuthProvider;
    readonly servers: ComposedSubServers;
  }
): void {
  const { env, auth, servers } = args;
  const subRouters = servers.routers({
    authServer: auth.server,
    getSqlClient: () => {
      const store = apiRequestAsyncLocalStorage.getStore();
      assert.defined(store, 'sub routes: request store missing');
      return store.sqlClient;
    },
    clock: env.clock,
    createId: env.createId,
  });
  for (const router of subRouters) shell.route('/', router);
}

function mountFeatureRouters(
  shell: Hono<ApiHonoEnv<AuthContext>>,
  args: {
    readonly env: ServerEnv;
    readonly auth: AuthProvider;
    readonly servers: ComposedSubServers;
    readonly sync: Awaited<ReturnType<typeof createSyncApp>>;
    readonly nextCheckpoint: () => string;
    readonly authHintCache: SaveAuthHintCache;
  }
): void {
  const { env, auth, servers, sync, nextCheckpoint, authHintCache } = args;
  mountBrowserTelemetryIngress(shell, { ...env, now: env.clock.now });
  mountAuthHandler(shell, { auth, env, authHintCache });
  shell
    .route('/', buildAuthApiRoutes(env, nextCheckpoint, authHintCache))
    .route('/', sync)
    .route('/', createPubSubApp(servers, env.events ?? undefined))
    .route(
      '/',
      createRoomApp(servers.roomGrants, servers.roomAdmitted, servers.roomEnded)
    )
    .route('/', createBugReporterTrustApp());
}

function createServerRequestDbMiddleware(args: {
  readonly env: ServerEnv;
  readonly auth: AuthProvider;
  readonly desiredClientConfig: DesiredClientConfig | null;
  readonly servers: ComposedSubServers;
}) {
  const { env, auth, desiredClientConfig, servers } = args;
  return createRequestDbMiddleware(env.secrets, {
    objectStore: env.blob,
    authServer: auth.server,
    authorizeSession: servers.authorizeSession,
    apiUrlOverride: env.serverUrl,
    protection: env.protection,
    clock: env.clock,
    timers: env.timers,
    random: env.random,
    http: { fetch: env.fetch },
    createId: env.createId,
    desiredClientConfig,
    openSqlClient: env.openSqlClient,
    ...(env.events === null ? {} : { pubsub: env.events }),
    ...(env.skipDatabaseUrlPolicy ? { skipDatabaseUrlPolicy: true } : {}),
  });
}

function createServerCors({ protection, serverUrl }: ServerEnv) {
  return createApiCors(allowedCorsOriginsForServer({ serverUrl, protection }));
}

function createServerRouter(args: {
  readonly env: ServerEnv;
  readonly auth: AuthProvider;
  readonly desiredClientConfig: DesiredClientConfig | null;
  readonly servers: ComposedSubServers;
  readonly app: ComposedSubs;
  readonly publicQuestions: readonly ReleasedQuestion[];
  readonly sync: Awaited<ReturnType<typeof createSyncApp>>;
  readonly log: ReturnType<typeof createAppLogger>;
  readonly nextCheckpoint: () => string;
  readonly authHintCache: SaveAuthHintCache;
}) {
  const { env, auth, desiredClientConfig, servers, sync, log } = args;
  const { protection } = env;
  const database = createServerRequestDbMiddleware({
    env,
    auth,
    desiredClientConfig,
    servers,
  });

  const shell = new Hono<ApiHonoEnv<AuthContext>>()
    .use('*', createRequestTelemetryMiddleware(env.clock.now))
    .use('*', createServerCors(env))
    .route('/', createCompanionAudioApp(env.blob, protection !== 'production'))
    .route(
      '/',
      createPublicAnswersApp({
        questions: args.publicQuestions,
        registry: args.app.queries,
        now: env.clock.now,
        edgeCache: env.edgeCache,
        database,
      })
    )
    .route('/', createDoorbellApp(env.events, { now: env.clock.now }))
    .use('*', database)
    .route(
      '/',
      createHealthApp(
        {
          clock: env.clock,
          timers: env.timers,
          pubsub: env.events,
        },
        API_PATH_PREFIX
      )
    );
  mountFeatureRouters(shell, {
    env,
    auth,
    servers,
    sync,
    nextCheckpoint: args.nextCheckpoint,
    authHintCache: args.authHintCache,
  });

  mountSubRouters(shell, { env, auth, servers });
  return shell.onError(createApiErrorHandler(log, protection !== 'production'));
}

export type CreateServerArgs = {
  readonly hosts?: ServerHosts;
  readonly clientConfigOwner?: 'this-server' | 'external';
  readonly rooms?: import('@platform/room-shared/room-service').RoomServicePort;
  readonly app: ComposedSubs;
  readonly servers: ComposedSubServers;
  readonly publicQuestions?: readonly ReleasedQuestion[];
};

function registerAuthConsumers(
  servers: ComposedSubServers,
  auth: AuthProvider,
  revocationPublisher?: ServerEnv['events']
): void {
  registerAccountDeletionConsumers(servers.outboxConsumers, auth.server);
  registerChangedAuthUserConsumer(servers.outboxConsumers, auth.server, {
    revocationPublisher: revocationPublisher ?? null,
  });
  registerProviderTokenRevocationConsumer(servers.outboxConsumers, auth);
}

function installServerHosts(
  env: ServerEnv,
  args: CreateServerArgs
): ServerHosts {
  setServerPubSub(env.events ?? undefined);
  setTopicFollowers(async (topics) => {
    const db = apiRequestAsyncLocalStorage.getStore()?.sqlClient;
    return db === undefined
      ? new Map()
      : await args.servers.topicFollowers({ db, topics });
  });
  registerAuthRevocationPublisher(env.events ?? null);
  const hosts = args.hosts ?? createServerHosts();
  hosts.externalEvents.install(
    createExternalEventHost({
      declarations: args.servers.externalEventHandlers,
      now: () => env.clock.now(),
      createId: env.createId,
    })
  );
  return hosts;
}

function startServerModules(input: {
  readonly env: ServerEnv;
  readonly args: CreateServerArgs;
  readonly hosts: ServerHosts;
  readonly nextCheckpoint: () => string;
  readonly authHintCache: SaveAuthHintCache;
}) {
  const { env, args, hosts, nextCheckpoint, authHintCache } = input;
  return Promise.all([
    createAuthProvider({
      module: env.auth,
      secretStore: env.secrets,
      apiUrlOverride: env.serverUrl,
      protection: env.protection,
      clock: env.clock,
      createId: env.createId,
      http: { fetch: env.fetch },
      onUserChanged: changedAuthUserOutbox({
        outboxConsumers: args.servers.outboxConsumers,
        clock: env.clock,
        createId: env.createId,
        nextCheckpoint,
      }),
      onProviderTokenReleased: recordReleasedProviderToken({
        clock: env.clock,
        createId: env.createId,
      }),
    }),
    createSyncAppMount({
      env,
      app: args.app,
      args,
      hosts,
      nextCheckpoint,
      authHintCache,
    }),
  ]);
}

function resolveDesiredClientConfig(
  env: ServerEnv,
  args: CreateServerArgs,
  modules: {
    readonly auth: AuthProvider;
  }
): DesiredClientConfig | null {
  if (args.clientConfigOwner === 'external') return null;
  return buildDesiredClientConfig({
    auth: modules.auth,
    billingConfigured: env.billing !== null,
    adminAccountIds: env.adminAccountIds ?? [],
    featureFlags: env.featureFlags ?? {},
    hasPublisher: env.events !== null,
  });
}

type SessionVerifier = (
  identity: HubMuxIdentity,
  token: string
) => Promise<HubMuxRebindOutcome>;

const serverSessionVerifiers = new WeakMap<object, SessionVerifier>();

export function verifyServerSession(
  app: object,
  identity: HubMuxIdentity,
  token: string
): Promise<HubMuxRebindOutcome> {
  const verify = serverSessionVerifiers.get(app);
  if (verify === undefined) {
    return Promise.resolve({
      kind: 'revoked',
      reason: 'session_revoked',
      epoch: 0,
    });
  }
  return verify(identity, token);
}

async function checkVerifiedSession(
  env: ServerEnv,
  sessionAuth: SessionAuth,
  identity: HubMuxIdentity,
  token: string
): Promise<HubMuxRebindOutcome> {
  const db = await env.openSqlClient({ connections: 1 });
  try {
    const request = new Request('https://mux.internal/api/auth/rebind', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        [ANON_ID_HEADER]: identity.deviceId,
      },
    });
    const resolved = appAuth(
      await sessionAuth.resolveAuthContext(db, request, false)
    );
    const matches =
      resolved !== null &&
      sessionAccountId(resolved) === identity.accountId &&
      resolved.deviceId === identity.deviceId;
    if (matches) return { kind: 'ok' };
    const deleted = await db.query(sql<{ readonly id: string }>`
      SELECT u.id FROM auth_account_devices d
      JOIN auth_users u ON u.id = d.user_id
      WHERE d.device_id = ${identity.deviceId} AND u.deleted_at IS NOT NULL
      LIMIT 1`);
    return {
      kind: 'revoked',
      reason: deleted.length > 0 ? 'account_withdrawn' : 'session_revoked',
      epoch: 0,
    };
  } catch {
    return { kind: 'revoked', reason: 'session_revoked', epoch: 0 };
  } finally {
    await db.disconnect().catch(() => undefined);
  }
}

function createServerSessionVerifier(
  env: ServerEnv,
  auth: AuthProvider,
  args: CreateServerArgs
): SessionVerifier {
  const sessionAuth = new SessionAuth(
    auth.server,
    { clock: env.clock, createId: env.createId },
    async (db, resolved) =>
      args.servers.authorizeSession?.({
        db,
        accountId: resolved.accountId,
        deviceId: resolved.deviceId,
        nowMs: env.clock.now(),
        ...(resolved.synthetic === undefined
          ? {}
          : { synthetic: resolved.synthetic }),
      })
  );
  return async (identity, token) => {
    const trimmed = token.trim();
    if (
      trimmed.length === 0 ||
      identity.accountId === null ||
      !isUuid(identity.deviceId)
    ) {
      return { kind: 'revoked', reason: 'session_revoked', epoch: 0 };
    }
    return checkVerifiedSession(env, sessionAuth, identity, trimmed);
  };
}

export async function createServer(env: ServerEnv, args: CreateServerArgs) {
  const log = createAppLogger(env);
  const nextCheckpoint = createMonotonicCheckpoint(() => env.clock.now()).next;
  registerTelemetryConsumers(args.servers, env);
  setOutboxConsumerRegistry(
    args.servers.outboxConsumers,
    args.app.topicMap,
    nextCheckpoint
  );

  const hosts = installServerHosts(env, args);
  const authHintCache = createSaveAuthHintCache(() => env.clock.now());
  const [auth, sync] = await startServerModules({
    env,
    args,
    hosts,
    nextCheckpoint,
    authHintCache,
  });

  registerAuthConsumers(args.servers, auth, env.events);
  const desiredClientConfig = resolveDesiredClientConfig(env, args, {
    auth,
  });

  const server = new Hono().route(
    API_PATH_PREFIX,
    createServerRouter({
      env,
      auth,
      desiredClientConfig,
      servers: args.servers,
      app: args.app,
      publicQuestions: args.publicQuestions ?? [],
      sync,
      log,
      nextCheckpoint,
      authHintCache,
    })
  );
  serverSessionVerifiers.set(
    server,
    createServerSessionVerifier(env, auth, args)
  );
  return server;
}
