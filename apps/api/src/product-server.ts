import { drainOutboxOnCron } from '@product/app-root-server/outbox-cron';
import {
  createSubscriptionBilling,
  EMBEDDED_TEST_STRIPE_PREFIX,
  EMBEDDED_TEST_STRIPE_PROVIDER,
  type EmbeddedStripeHandler,
  openEmbeddedTestStripeSlot,
} from './billing-boot';
import {
  createBootAfterResponse,
  createBootStore,
  createLazyObjectStore,
  createRequestSqlOpener,
  createWorkerRoomService,
} from './boot-dependencies';
import { hubPublisher } from './live-updates-publisher';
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
  observeRoomAuthority,
  recordScheduledHeartbeat,
  telemetryEndpointOptions,
  type WorkerTelemetryRuntime,
} from './worker-telemetry';

// @io-wall-ok random
// @api-wall-ok

import { context, SpanKind, SpanStatusCode } from '@opentelemetry/api';
import { ThrowingCrashHandler } from '@platform/assert-shared/crash-handler-throwing';
import { assert } from '@platform/assert-shared/singleton';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import { createScopedHttpClient } from '@platform/http-client-shared/scoped-http-client';
import { createLogger } from '@platform/logger-shared/logger';
import { observedWaitUntil } from '@platform/observability-server/observe-background-work';
import {
  extractRequestContext,
  injectRequestHeaders,
} from '@platform/observability-server/worker-worker';
import { ATTR } from '@platform/observability-shared/attributes';
import { withSpan } from '@platform/observability-shared/span';
import type { SubscriptionProviders } from '@platform/payments-shared/providers';
import { isSecretStoreError } from '@platform/secret-store-shared/is-secret-store-error';
import { AuthProviderConfigError } from '@platform/sign-in-shared/auth-provider-module';
import {
  type ConflictBackoff,
  timerBackoff,
} from '@platform/sql-client-shared/conflict-retry';
import type { BrowserTelemetryEnv } from '@product/app-root-server/browser-telemetry-ingress';
import type { createServer } from '@product/app-root-server/create-server';
import { createApiObjectStore } from '@product/app-root-server/object-store';
import { observeScheduledOutboxDrain } from '@product/app-root-server/outbox-health';
import type { ServerHosts } from '@product/app-root-server/server-hosts';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import {
  assertSecretsEnvBinding,
  ConfigurationError,
  readAdminAccountIds,
  readDeploymentProtection,
  readOptionalApiUrlOverride,
  readOptionalDatabaseUrlOverride,
  workerEnvToSecretRecord,
} from '@product/app-root-shared/env';
import { readFeatureFlagOverrides } from '@product/app-root-shared/feature-flags';
import { createApiSecretStore } from '@product/app-root-shared/secret-store';
import type { EdgeCache, ServerEnv } from '@product/app-root-shared/server-env';
import type {
  ExecutionContext,
  ExportedHandler,
  ScheduledController,
} from '@product/app-root-shared/worker-handler';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';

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
  readonly telemetryEnv: BrowserTelemetryEnv;
  readonly handleEmbeddedTestStripe: EmbeddedStripeHandler | null;
};

const bootStore = createBootStore<BootedApp>(mintWallSeed);

export { createSubscriptionBilling };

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
  readonly edgeCache: EdgeCache;
  readonly billing: SubscriptionProviders | null;
  readonly openSqlClient: ServerEnv['openSqlClient'];
  readonly serverUrl: ReturnType<typeof readOptionalApiUrlOverride>;
  readonly auth: ServerEnv['auth'];
}): ServerEnv {
  const { env, secretStore } = args;
  return {
    clock: wallClock,
    timers: wallTimers,
    createId: () => crypto.randomUUID(),
    random: () => Math.random(),
    seed: bootStore.getWallSeed(),
    openSqlClient: args.openSqlClient,
    events: hubPublisher(env.PUBSUB_HUB, wallTimers),
    kv: null,
    edgeCache: args.edgeCache,
    blob: args.objectStore,
    billing: args.billing,
    secrets: secretStore,
    auth: args.auth,
    moderation: shippedModerationRules(),
    protection: readDeploymentProtection(env),
    adminAccountIds: readAdminAccountIds(env),
    featureFlags: readFeatureFlagOverrides(env),
    serverUrl: args.serverUrl,
    ...telemetryEndpointOptions(env, workerHttp, () => crypto.randomUUID()),
    ...businessEventDeliveryOptions(env, workerHttp, wallTimers, () =>
      crypto.randomUUID()
    ),
    skipDatabaseUrlPolicy: false,
    fetch: observedFetch,
  };
}

function openBootCore(env: ApiWorkerEnv) {
  const secretsEnv = assertSecretsEnvBinding(env);
  const secretStore = createApiSecretStore(
    workerEnvToSecretRecord(env),
    wallClock.now
  );
  const objectStore = createLazyObjectStore(() =>
    createApiObjectStore(secretStore, {
      secretsEnv,
      now: wallClock.now,
      http: workerHttp,
    })
  );
  const serverUrl = readOptionalApiUrlOverride(env);
  const openSqlClient = createRequestSqlOpener({
    env,
    secretStore,
    databaseUrlOverride: readOptionalDatabaseUrlOverride(env),
    dbScope: appPostgresDbScope(),
    timers: wallTimers,
    now: wallClock.now,
  });
  return { secretStore, objectStore, serverUrl, openSqlClient };
}

async function bootApp(env: ApiWorkerEnv): Promise<BootedApp> {
  const { secretStore, objectStore, serverUrl, openSqlClient } =
    openBootCore(env);
  let bootedAppRef: App | null = null;
  const embeddedSlot = await openEmbeddedTestStripeSlot({
    env,
    apiOrigin: serverUrl,
    secretStore,
    openSqlClient,
    now: wallClock.now,
    log,
    getApp: () => bootedAppRef,
  });
  const billingSetup = createSubscriptionBilling({
    env,
    secretStore,
    now: wallClock.now,
    fetch: observedFetch,
    log,
    ...(embeddedSlot === null
      ? {}
      : { extraModules: [embeddedSlot.providerModule] }),
  });
  const [billing, cache, authProvider, { bootProductServer }] =
    await Promise.all([
      billingSetup,
      import('./worker-edge-cache'),
      import('@product/app-shell-server/app-auth-provider'),
      import('./product-server-mount'),
    ]);
  if (billing === null) {
    log.warn('no billing provider configured; billing routes will return 503');
  }
  const serverEnv = buildServerEnv({
    env,
    secretStore,
    objectStore,
    edgeCache: cache.workerEdgeCache(),
    billing,
    openSqlClient,
    serverUrl,
    auth: authProvider.APP_AUTH_PROVIDER,
  });
  const rooms = createWorkerRoomService({
    env,
    now: wallClock.now,
    timers: wallTimers,
    observeAuthority: observeRoomAuthority,
  });
  const booted = await bootProductServer({ serverEnv, billing, rooms });
  bootedAppRef = booted.app;
  return {
    ...booted,
    telemetryEnv: buildTelemetryEnv(serverEnv),
    handleEmbeddedTestStripe:
      embeddedSlot !== null &&
      billing?.testCheckout?.provider === EMBEDDED_TEST_STRIPE_PROVIDER
        ? embeddedSlot.handleRequest
        : null,
  };
}

function buildTelemetryEnv(serverEnv: ServerEnv): BrowserTelemetryEnv {
  return {
    serverUrl: serverEnv.serverUrl,
    protection: serverEnv.protection,
    fetch: serverEnv.fetch,
    ...(serverEnv.ingestBrowserMetrics === undefined
      ? {}
      : { ingestBrowserMetrics: serverEnv.ingestBrowserMetrics }),
    ...(serverEnv.telemetryExport === undefined
      ? {}
      : { telemetryExport: serverEnv.telemetryExport }),
    ...(serverEnv.observabilityEnvironment === undefined
      ? {}
      : { observabilityEnvironment: serverEnv.observabilityEnvironment }),
    now: serverEnv.clock.now,
  };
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

export const ensureProductRuntime = ensureApp;

const bootAhead = createBootAfterResponse({
  isPending: () => bootStore.getState().kind === 'pending',
  boot: ensureApp,
  warn: (error) => {
    log.warn('api boot ahead of the next request failed', { error });
  },
  timers: wallTimers,
});

export const warmProductApp = bootAhead.warmProductApp;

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
    if (preflight.ok && bootAhead.isPending())
      ctx.waitUntil(bootAhead.bootAfterResponse(env));
    return preflight;
  }

  const booted = await ensureApp(env);
  if (booted === null) return fatalConfigResponse(request, env);
  if (url.pathname.startsWith(EMBEDDED_TEST_STRIPE_PREFIX)) {
    if (booted.handleEmbeddedTestStripe === null) {
      return new Response('Not found', { status: 404 });
    }
    return booted.handleEmbeddedTestStripe(request, env, ctx);
  }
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
        [ATTR.CODE_FILE_PATH]: 'apps/api/src/product-server.ts',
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
    waitUntil: observedWaitUntil(ctx.waitUntil.bind(ctx), telemetry.flushWith),
    passThroughOnException: () => ctx.passThroughOnException(),
  };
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

function tracedWaits(backoff: ConflictBackoff): ConflictBackoff {
  return {
    random: backoff.random,
    wait: (ms) => withSpan('outbox.wait', () => backoff.wait(ms)),
  };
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
    const scheduledMetrics = recordScheduledHeartbeat(env, workerHttp, () =>
      crypto.randomUUID()
    );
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
              pubsub: hubPublisher(env.PUBSUB_HUB, wallTimers),
              http: workerHttp,
              clock: wallClock,
              createId: () => crypto.randomUUID(),
              backoff: tracedWaits(
                timerBackoff({
                  setTimeout: (fn, ms) => wallTimers.setTimeout(fn, ms),
                  random: () => Math.random(),
                })
              ),
            });
          }, scheduledMetrics?.recordDrain);
          if (processed > 0) log.info('outbox cron drained', { processed });
        },
        {
          [ATTR.CODE_FILE_PATH]: 'apps/api/src/product-server.ts',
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
