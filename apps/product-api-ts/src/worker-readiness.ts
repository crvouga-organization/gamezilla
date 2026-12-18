// @io-wall-ok random

import {
  HEALTH_HEADERS,
  readiness,
} from '@libs/app-root-server-ts/readiness-probe';
import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import {
  assertSecretsEnvBinding,
  ConfigurationError,
  readDeploymentProtection,
  readOptionalApiUrlOverride,
  readOptionalDatabaseUrlOverride,
  workerEnvToSecretRecord,
} from '@libs/app-root-shared-ts/env';
import { ApiSecretName } from '@libs/app-root-shared-ts/secret-names';
import { createApiSecretStore } from '@libs/app-root-shared-ts/secret-store';
import type { ExecutionContext } from '@libs/app-root-shared-ts/worker-handler';
import { assertNonProdDatabaseUrl } from '@libs/db-shared-ts/database-url-policy';
import { appPostgresDbScope } from '@libs/db-shared-ts/scope';
import { validateAppAuthConfig } from '@libs/runtime-server-ts/app-auth-config';
import { context, SpanKind, SpanStatusCode } from '@opentelemetry/api';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { AuthProviderConfigError } from '@pkgs/auth-root-shared-ts/auth-provider-module';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import { createScopedHttpClient } from '@pkgs/http-client-shared-ts/scoped-http-client';
import { createLogger } from '@pkgs/logger-shared-ts/logger';
import { observeBackgroundWork } from '@pkgs/observability-root-server-ts/observe-background-work';
import { extractRequestContext } from '@pkgs/observability-root-server-ts/worker-worker';
import { ATTR } from '@pkgs/observability-root-shared-ts/attributes';
import { withSpan } from '@pkgs/observability-root-shared-ts/span';
import { createHubPublisher } from '@pkgs/pubsub-websocket-server-ts/hub-publisher';
import { isSecretStoreError } from '@pkgs/secret-store-shared-ts/is-secret-store-error';
import { openSqlClientForBoot } from './boot-dependencies';
import { isBootFatal, markBootFatal } from './boot-fatal';
import { runWorkerHttp } from './worker-http';
import {
  corsAllowedOriginsForEnv,
  corsHeadersForRequest,
  fatalConfigResponse,
  handleHealthRequest,
  hidesErrorDetail,
  preflightResponse,
} from './worker-route-responses';
import {
  ensureWorkerTelemetry,
  type WorkerTelemetryRuntime,
} from './worker-telemetry';

const log = createLogger({ name: 'server', now: wallClock.now });
const workerHttp = createScopedHttpClient(createGlobalHttpClient());
let nonProdDbPolicyChecked = false;
let productWarmStarted = false;

function latchFatal(reason: string): void {
  if (markBootFatal()) {
    log.error('api fatal: refusing to serve', { reason });
  }
}

function isFatalConfigError(err: unknown): boolean {
  return (
    err instanceof ConfigurationError ||
    err instanceof AuthProviderConfigError ||
    isSecretStoreError(err)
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

async function warmProductAfterResponse(env: ApiWorkerEnv): Promise<void> {
  await new Promise<void>((resolve) => {
    wallTimers.setTimeout(resolve, 0);
  });
  try {
    const product = await import('./product-server');
    await product.warmProductApp(env);
  } catch (error: unknown) {
    log.warn('api boot ahead of the next request failed', { error });
  }
}

function scheduleWarmProduct(env: ApiWorkerEnv, ctx: ExecutionContext): void {
  if (productWarmStarted) return;
  productWarmStarted = true;
  ctx.waitUntil(warmProductAfterResponse(env));
}

async function readOptionalSecret(
  secretStore: ReturnType<typeof createApiSecretStore>,
  name: string
): Promise<string | null> {
  const raw = (await secretStore.getOptional(name))?.readSecretValue();
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return trimmed.length > 0 ? trimmed : null;
}

async function validateReadinessConfig(env: ApiWorkerEnv) {
  assertSecretsEnvBinding(env);
  const protection = readDeploymentProtection(env);
  const secretStore = createApiSecretStore(
    workerEnvToSecretRecord(env),
    wallClock.now
  );
  const databaseUrlOverride = readOptionalDatabaseUrlOverride(env);
  const dbUrl =
    databaseUrlOverride !== null && databaseUrlOverride.length > 0
      ? databaseUrlOverride
      : (await secretStore.getRequired(ApiSecretName.dbUrl)).readSecretValue();
  assert.nonEmptyString(dbUrl, 'DATABASE_URL must be a non-empty string');
  if (protection !== 'production' && !nonProdDbPolicyChecked) {
    await assertNonProdDatabaseUrl(dbUrl, {
      surface: 'api-worker',
      protection,
    });
    nonProdDbPolicyChecked = true;
  }
  const apiUrlOverride = readOptionalApiUrlOverride(env);
  if (apiUrlOverride === null || apiUrlOverride.length === 0) {
    await secretStore.getRequired(ApiSecretName.apiUrl);
  }
  await validateAppAuthConfig({
    readSecret: (name) => readOptionalSecret(secretStore, name),
    isProduction: protection === 'production',
  });
  return { secretStore, databaseUrlOverride };
}

async function runTracedFastFetch(
  request: Request,
  env: ApiWorkerEnv,
  ctx: ExecutionContext,
  handle: (observedCtx: ExecutionContext) => Promise<Response>
): Promise<Response> {
  return runWorkerHttp(workerHttp, env, ctx, async (scopedCtx) => {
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
      const parent = extractRequestContext(request.headers);
      return await context.with(parent, () =>
        withSpan(
          'worker.fetch',
          async (span) => {
            const response = await handle(
              observedExecutionContext(scopedCtx, telemetry)
            );
            span.setAttribute(ATTR.HTTP_RESPONSE_STATUS_CODE, response.status);
            if (response.status >= 500) {
              span.setStatus({ code: SpanStatusCode.ERROR });
            }
            return response;
          },
          {
            [ATTR.HTTP_REQUEST_METHOD]: request.method,
            [ATTR.CODE_FILE_PATH]: 'apps/product-api-ts/src/worker-readiness.ts',
            [ATTR.CODE_FUNCTION_NAME]: 'fetch',
          },
          { kind: SpanKind.SERVER }
        )
      );
    } catch (err: unknown) {
      if (err instanceof ConfigurationError) {
        latchFatal(err.message);
        return fatalConfigResponse(request, env);
      }
      log.error('top-level handler error', { error: err });
      if (!hidesErrorDetail(env)) throw err;
      if (request.method === 'OPTIONS') {
        return preflightResponse(
          request,
          corsAllowedOriginsForEnv(env, request)
        );
      }
      return new Response(JSON.stringify({ error: 'Internal server error' }), {
        status: 500,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          ...corsHeadersForRequest(
            request,
            corsAllowedOriginsForEnv(env, request)
          ),
        },
      });
    } finally {
      telemetry.flushWith(scopedCtx.waitUntil.bind(scopedCtx));
    }
  });
}

export function handleFastHealth(
  request: Request,
  env: ApiWorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  return runTracedFastFetch(request, env, ctx, async () => {
    const response = handleHealthRequest(request, '/api/health', env);
    assert.defined(response, 'health response expected for GET/HEAD /api/health');
    return response;
  });
}

export function handleFastPreflight(
  request: Request,
  env: ApiWorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  return runTracedFastFetch(request, env, ctx, async (observedCtx) => {
    const preflight = preflightResponse(
      request,
      corsAllowedOriginsForEnv(env, request)
    );
    if (preflight.ok) scheduleWarmProduct(env, observedCtx);
    return preflight;
  });
}

export function handleFastReadiness(
  request: Request,
  env: ApiWorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  return runTracedFastFetch(request, env, ctx, async (observedCtx) => {
    if (isBootFatal()) return fatalConfigResponse(request, env);
    let validated: Awaited<ReturnType<typeof validateReadinessConfig>>;
    try {
      validated = await validateReadinessConfig(env);
    } catch (err: unknown) {
      if (isFatalConfigError(err)) {
        latchFatal(err instanceof Error ? err.message : String(err));
        return fatalConfigResponse(request, env);
      }
      throw err;
    }
    const dbScope = appPostgresDbScope();
    const sqlClient = await withSpan(
      'db.open',
      () =>
        openSqlClientForBoot({
          env,
          secretStore: validated.secretStore,
          databaseUrlOverride: validated.databaseUrlOverride,
          dbScope,
          connections: 1,
          now: wallClock.now,
        }),
      {
        [ATTR.DB_SYSTEM_NAME]: 'postgresql',
        [ATTR.CODE_FILE_PATH]: 'apps/product-api-ts/src/worker-readiness.ts',
        [ATTR.CODE_FUNCTION_NAME]: 'openReadinessSqlClient',
      }
    );
    try {
      const pubsub =
        env.PUBSUB_HUB === undefined
          ? null
          : createHubPublisher(env.PUBSUB_HUB);
      const body = await readiness(
        { clock: wallClock, timers: wallTimers, pubsub },
        sqlClient
      );
      scheduleWarmProduct(env, observedCtx);
      const cors = corsHeadersForRequest(
        request,
        corsAllowedOriginsForEnv(env, request)
      );
      return new Response(JSON.stringify(body), {
        status: body.status === 'pass' ? 200 : 503,
        headers: {
          ...HEALTH_HEADERS,
          ...cors,
        },
      });
    } finally {
      observedCtx.waitUntil(
        sqlClient.disconnect().catch((error: unknown) =>
          withSpan('db.disconnect', () => Promise.reject(error), {
            [ATTR.DB_SYSTEM_NAME]: 'postgresql',
            [ATTR.CODE_FILE_PATH]:
              'apps/product-api-ts/src/worker-readiness.ts',
            [ATTR.CODE_FUNCTION_NAME]: 'disconnect',
          }).catch(() => undefined)
        )
      );
    }
  });
}
