import { drainOutboxOnCron } from '@libs/app-root-server-ts/outbox-cron';
import { createBootStore, openSqlClientForBoot } from './boot-dependencies';
import { mountProductApp } from './product-server-mount';
import { recordTopLevelServerCrash } from './top-level-crash-metrics';
import { toHonoExecutionContext } from './worker-execution-context';
import { runWorkerHttp } from './worker-http';
import {
  corsAllowedOriginsForEnv,
  corsHeadersForRequest,
  fatalConfigResponse,
  handleHealthRequest,
  handleMisroutedSsoCallback,
  hidesErrorDetail,
  preflightResponse,
} from './worker-route-responses';
import {
  businessEventDeliveryOptions,
  ensureWorkerTelemetry,
  recordScheduledHeartbeat,
  telemetryEndpointOptions,
  type WorkerTelemetryRuntime,
} from './worker-telemetry';

// @io-wall-ok random
// @api-wall-ok

import { createServer } from '@libs/app-root-server-ts/create-server';
import { createApiObjectStore } from '@libs/app-root-server-ts/object-store';
import { observeScheduledOutboxDrain } from '@libs/app-root-server-ts/outbox-health';
import { PUBSUB_HEALTH_TOPIC } from '@libs/app-root-server-ts/pubsub-route';
import type { ServerHosts } from '@libs/app-root-server-ts/server-hosts';
import { createServerHosts } from '@libs/app-root-server-ts/server-hosts';
import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import {
  assertSecretsEnvBinding,
  ConfigurationError,
  readAdminAccountIds,
  readBillingProviderBinding,
  readDeploymentProtection,
  readOptionalApiUrlOverride,
  readOptionalDatabaseUrlOverride,
  readUsageLimitsJson,
  resolveCheckoutProvider,
  workerEnvToSecretRecord,
} from '@libs/app-root-shared-ts/env';
import { readFeatureFlagOverrides } from '@libs/app-root-shared-ts/feature-flags';
import { createApiSecretStore } from '@libs/app-root-shared-ts/secret-store';
import type { ServerEnv } from '@libs/app-root-shared-ts/server-env';
import type {
  ExecutionContext,
  ExportedHandler,
  ScheduledController,
} from '@libs/app-root-shared-ts/worker-handler';
import { PLUS_MEMBERSHIP_OFFER } from '@libs/billing-shared-ts/plus-membership-offer';
import { appPostgresDbScope } from '@libs/db-shared-ts/scope';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import { createRoomAuthorityIndex } from '@libs/room-app-server-ts/room-authority-hub';
import { createRoomService } from '@libs/room-app-shared-ts/create-room-service';
import { APP_AUTH_PROVIDER } from '@libs/runtime-server-ts/app-auth-provider';
import { context, SpanKind, SpanStatusCode } from '@opentelemetry/api';
import { ThrowingCrashHandler } from '@pkgs/assert-root-shared-ts/crash-handler-throwing';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { AuthProviderConfigError } from '@pkgs/auth-root-shared-ts/auth-provider-module';
import {
  createConfiguredMembershipProviders,
  MembershipProviderConfigError,
  membershipSecretReader,
} from '@pkgs/billing-providers-server-ts/billing-providers';
import type { MembershipProviders } from '@pkgs/billing-root-shared-ts/providers';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import { createScopedHttpClient } from '@pkgs/http-client-shared-ts/scoped-http-client';
import { createLogger, type Logger } from '@pkgs/logger-shared-ts/logger';
import { observeBackgroundWork } from '@pkgs/observability-root-server-ts/observe-background-work';
import {
  extractRequestContext,
  injectRequestHeaders,
} from '@pkgs/observability-root-server-ts/worker-worker';
import { ATTR } from '@pkgs/observability-root-shared-ts/attributes';
import { withSpan } from '@pkgs/observability-root-shared-ts/span';
import { createHubPublisher } from '@pkgs/pubsub-websocket-server-ts/hub-publisher';
import { isSecretStoreError } from '@pkgs/secret-store-shared-ts/is-secret-store-error';
import { timerBackoff } from '@pkgs/sql-client-root-shared-ts/conflict-retry';

assert.registerCrashHandler(new ThrowingCrashHandler());

function mintWallSeed(): bigint {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let n = 0n;
  for (const b of bytes) {
    n = (n << 8n) | BigInt(b);
  }
  return n === 0n ? 1n : n;
}

const log = createLogger({ name: 'server', now: wallClock.now });
const workerHttp = createScopedHttpClient(createGlobalHttpClient());

type App = Awaited<ReturnType<typeof createServer>>;

type BootedApp = {
  readonly app: App;
  readonly hosts: ServerHosts;
};

const bootStore = createBootStore<BootedApp>(mintWallSeed);

export async function createMembershipBilling(args: {
  readonly env: ApiWorkerEnv;
  readonly secretStore: ReturnType<typeof createApiSecretStore>;
  readonly now: () => number;
  readonly fetch: (
    input: RequestInfo | URL,
    init?: RequestInit
  ) => Promise<Response>;
  readonly log: Logger;
}): Promise<MembershipProviders | null> {
  try {
    return await createConfiguredMembershipProviders({
      env: {
        readSecret: membershipSecretReader(args.secretStore),
        offer: PLUS_MEMBERSHIP_OFFER,
        now: args.now,
        fetch: args.fetch,
      },
      chooseCheckout: (configured) =>
        resolveCheckoutProvider(
          readBillingProviderBinding(args.env),
          configured
        ),
      log: args.log,
    });
  } catch (error) {
    if (
      error instanceof MembershipProviderConfigError ||
      error instanceof ConfigurationError
    ) {
      args.log.error('Invalid billing configuration. Purchases are disabled.', {
        kind: error.name,
        message: error.message,
        configuredProvider: readBillingProviderBinding(args.env),
      });
      return null;
    }
    throw error;
  }
}

function observedFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  return withSpan(
    'http.client.request',
    () => {
      const headers = new Headers(init?.headers);
      injectRequestHeaders(headers);
      return workerHttp.fetch(input, { ...init, headers });
    },
    { [ATTR.HTTP_REQUEST_METHOD]: init?.method ?? 'GET' },
    { kind: SpanKind.CLIENT }
  );
}

function latchFatal(reason: string): void {
  if (bootStore.markFatal()) {
    log.error('api fatal: refusing to serve', { reason });
  }
}

function buildServerEnv(args: {
  readonly env: ApiWorkerEnv;
  readonly secretStore: ReturnType<typeof createApiSecretStore>;
  readonly objectStore: Awaited<ReturnType<typeof createApiObjectStore>>;
  readonly billing: MembershipProviders | null;
  readonly dbScope: ReturnType<typeof appPostgresDbScope>;
  readonly serverUrl: ReturnType<typeof readOptionalApiUrlOverride>;
  readonly databaseUrlOverride: ReturnType<
    typeof readOptionalDatabaseUrlOverride
  >;
}): ServerEnv {
  const {
    env,
    secretStore,
    objectStore,
    billing,
    dbScope,
    serverUrl,
    databaseUrlOverride,
  } = args;
  const usageLimitsJson = readUsageLimitsJson(env);
  return {
    clock: wallClock,
    timers: wallTimers,
    createId: () => crypto.randomUUID(),
    random: () => Math.random(),
    seed: bootStore.getWallSeed(),
    openSqlClient: (sqlArgs) =>
      openSqlClientForBoot({
        env,
        secretStore,
        databaseUrlOverride,
        dbScope,
        connections: sqlArgs?.connections,
        expectedReads: sqlArgs?.expectedReads,
        now: wallClock.now,
      }),
    events:
      env.PUBSUB_HUB === undefined ? null : createHubPublisher(env.PUBSUB_HUB),
    kv: null,
    blob: objectStore,
    billing,
    secrets: secretStore,
    auth: APP_AUTH_PROVIDER,
    moderation: shippedModerationRules(),
    protection: readDeploymentProtection(env),
    adminAccountIds: readAdminAccountIds(env),
    ...(usageLimitsJson === undefined ? {} : { usageLimitsJson }),
    featureFlags: readFeatureFlagOverrides(env),
    serverUrl,
    ...telemetryEndpointOptions(env),
    ...businessEventDeliveryOptions(env, workerHttp, wallTimers),
    observabilityCollectorToken:
      env.OBSERVABILITY_COLLECTOR_TOKEN?.trim() || null,
    observabilityCollectorUser:
      env.OBSERVABILITY_COLLECTOR_USER?.trim() || null,
    skipDatabaseUrlPolicy: false,
    fetch: observedFetch,
  };
}

async function bootApp(env: ApiWorkerEnv): Promise<BootedApp> {
  const secretsEnv = assertSecretsEnvBinding(env);
  const secretStore = createApiSecretStore(
    workerEnvToSecretRecord(env),
    wallClock.now
  );
  const objectStore = await createApiObjectStore(secretStore, {
    secretsEnv,
    now: wallClock.now,
    http: workerHttp,
  });
  const dbScope = appPostgresDbScope();
  const serverUrl = readOptionalApiUrlOverride(env);
  const databaseUrlOverride = readOptionalDatabaseUrlOverride(env);
  const billing = await createMembershipBilling({
    env,
    secretStore,
    now: wallClock.now,
    fetch: observedFetch,
    log,
  });
  if (billing === null) {
    log.warn('no billing provider configured; billing routes will return 503');
  }

  const serverEnv = buildServerEnv({
    env,
    secretStore,
    objectStore,
    billing,
    dbScope,
    serverUrl,
    databaseUrlOverride,
  });
  const rooms = createRoomService(env.ROOM, {
    authorityIndex: createRoomAuthorityIndex(env.PUBSUB_HUB),
  });
  const hosts = createServerHosts();
  const mounted = mountProductApp({
    serverEnv,
    billing,
    rooms,
    externalReads: hosts.externalReads.current,
  });
  const app = await createServer(serverEnv, {
    rooms,
    hosts,
    app: mounted.app,
    servers: mounted.servers,
  });
  return { app, hosts };
}

function ensureApp(env: ApiWorkerEnv): Promise<BootedApp | null> {
  return bootStore.ensure(async () => {
    try {
      return await bootApp(env);
    } catch (err: unknown) {
      if (
        err instanceof ConfigurationError ||
        err instanceof AuthProviderConfigError ||
        isSecretStoreError(err)
      ) {
        latchFatal(err instanceof Error ? err.message : String(err));
        return null;
      }
      throw err;
    }
  });
}

async function bootAfterResponse(env: ApiWorkerEnv): Promise<void> {
  await new Promise<void>((resolve) => {
    wallTimers.setTimeout(resolve, 0);
  });
  try {
    await ensureApp(env);
  } catch (error: unknown) {
    log.warn('api boot ahead of the next request failed', { error });
  }
}

export function warmProductApp(env: ApiWorkerEnv): Promise<void> {
  if (bootStore.getState().kind !== 'pending') return Promise.resolve();
  return bootAfterResponse(env);
}

async function handleWorkerFetch(
  request: Request,
  env: ApiWorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  const url = new URL(request.url);

  const health = handleHealthRequest(request, url.pathname, env);
  if (health !== null) return health;

  const ssoBounce = handleMisroutedSsoCallback(request, env);
  if (ssoBounce !== null) return ssoBounce;

  if (request.method === 'OPTIONS') {
    const preflight = preflightResponse(
      request,
      corsAllowedOriginsForEnv(env, request)
    );
    if (preflight.ok && bootStore.getState().kind === 'pending')
      ctx.waitUntil(bootAfterResponse(env));
    return preflight;
  }

  const booted = await ensureApp(env);
  if (booted === null) return fatalConfigResponse(request, env);
  return booted.app.fetch(request, env, toHonoExecutionContext(ctx));
}

type TraceInputs = {
  readonly request: Request;
  readonly env: ApiWorkerEnv;
  readonly ctx: ExecutionContext;
  readonly telemetry: WorkerTelemetryRuntime;
  readonly trace: { traceId?: string };
};

function traceFetch({
  request,
  env,
  ctx,
  telemetry,
  trace,
}: TraceInputs): Promise<Response> {
  const parent = extractRequestContext(request.headers);
  return context.with(parent, () =>
    withSpan(
      'worker.fetch',
      async (span) => {
        trace.traceId = span.spanContext().traceId;
        const response = await handleWorkerFetch(
          request,
          env,
          observedExecutionContext(ctx, telemetry)
        );
        span.setAttribute(ATTR.HTTP_RESPONSE_STATUS_CODE, response.status);
        if (response.status >= 500) {
          span.setStatus({ code: SpanStatusCode.ERROR });
        }
        return response;
      },
      {
        [ATTR.HTTP_REQUEST_METHOD]: request.method,
        [ATTR.CODE_FILE_PATH]: 'apps/product-api-ts/src/product-server.ts',
        [ATTR.CODE_FUNCTION_NAME]: 'fetch',
      },
      { kind: SpanKind.SERVER }
    )
  );
}

function observedExecutionContext(
  ctx: ExecutionContext,
  telemetry: WorkerTelemetryRuntime
): ExecutionContext {
  return {
    waitUntil: (work) =>
      ctx.waitUntil(observeBackgroundWork(work, telemetry.forceFlush)),
    passThroughOnException: () => ctx.passThroughOnException(),
  };
}

async function touchPubSubHub(
  namespace: NonNullable<ApiWorkerEnv['PUBSUB_HUB']>
): Promise<void> {
  try {
    await createHubPublisher(namespace).publish(PUBSUB_HEALTH_TOPIC, {
      ok: true,
    });
  } catch (error: unknown) {
    log.warn('pubsub hub touch failed', { error });
  }
}

function handleFetchError(
  request: Request,
  env: ApiWorkerEnv,
  err: unknown
): Response {
  const message = err instanceof Error ? err.message : String(err);
  recordTopLevelServerCrash(request, log);
  if (err instanceof ConfigurationError) {
    latchFatal(message);
    return fatalConfigResponse(request, env);
  }
  log.error('top-level handler error', { error: err });
  if (!hidesErrorDetail(env)) throw err;

  if (request.method === 'OPTIONS') {
    return preflightResponse(request, corsAllowedOriginsForEnv(env, request));
  }

  return new Response(JSON.stringify({ error: 'Internal server error' }), {
    status: 500,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...corsHeadersForRequest(request, corsAllowedOriginsForEnv(env, request)),
    },
  });
}

const workerImplementation = {
  async fetch(
    request: Request,
    env: ApiWorkerEnv,
    ctx: ExecutionContext
  ): Promise<Response> {
    const trace: { traceId?: string } = {};
    let telemetry: WorkerTelemetryRuntime = {
      flushWith: () => undefined,
      forceFlush: async () => undefined,
    };
    try {
      telemetry = ensureWorkerTelemetry(
        env,
        () => crypto.randomUUID(),
        workerHttp
      );
      return await traceFetch({ request, env, ctx, telemetry, trace });
    } catch (err: unknown) {
      return handleFetchError(request, env, err);
    } finally {
      telemetry.flushWith(ctx.waitUntil.bind(ctx));
    }
  },

  async scheduled(
    _controller: ScheduledController,
    env: ApiWorkerEnv,
    ctx: ExecutionContext
  ): Promise<void> {
    const telemetry = ensureWorkerTelemetry(
      env,
      () => crypto.randomUUID(),
      workerHttp
    );
    const scheduledMetrics = recordScheduledHeartbeat(env, workerHttp);
    if (env.PUBSUB_HUB !== undefined)
      ctx.waitUntil(touchPubSubHub(env.PUBSUB_HUB));
    try {
      await withSpan(
        'outbox.drain',
        async () => {
          const processed = await observeScheduledOutboxDrain(async () => {
            const booted = await ensureApp(env);
            if (booted === null)
              throw new ConfigurationError(
                'Cannot drain outbox: application boot failed'
              );
            return drainOutboxOnCron(env, {
              hosts: booted.hosts,
              pubsub:
                env.PUBSUB_HUB === undefined
                  ? null
                  : createHubPublisher(env.PUBSUB_HUB),
              http: workerHttp,
              clock: wallClock,
              createId: () => crypto.randomUUID(),
              backoff: timerBackoff({
                setTimeout: (fn, ms) => wallTimers.setTimeout(fn, ms),
                random: () => Math.random(),
              }),
            });
          }, scheduledMetrics?.recordDrain);
          if (processed > 0) log.info('outbox cron drained', { processed });
        },
        {
          [ATTR.CODE_FILE_PATH]: 'apps/product-api-ts/src/product-server.ts',
          [ATTR.CODE_FUNCTION_NAME]: 'scheduled',
        }
      );
    } catch (err: unknown) {
      log.error('outbox cron drain failed', { error: err });
      if (!hidesErrorDetail(env)) throw err;
    } finally {
      ctx.waitUntil(
        telemetry.forceFlush().then(() => scheduledMetrics?.forceFlush())
      );
    }
  },
} satisfies ExportedHandler<ApiWorkerEnv>;

export default {
  ...workerImplementation,
  fetch(request, env, ctx) {
    return runWorkerHttp(workerHttp, env, ctx, (context) =>
      workerImplementation.fetch(request, env, context)
    );
  },
  scheduled(controller, env, ctx) {
    return runWorkerHttp(workerHttp, env, ctx, (context) =>
      workerImplementation.scheduled(controller, env, context)
    );
  },
} satisfies ExportedHandler<ApiWorkerEnv>;
