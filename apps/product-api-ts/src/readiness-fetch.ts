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
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { AuthProviderConfigError } from '@pkgs/auth-root-shared-ts/auth-provider-module';
import { createLogger } from '@pkgs/logger-shared-ts/logger';
import { createHubPublisher } from '@pkgs/pubsub-websocket-server-ts/hub-publisher';
import { isSecretStoreError } from '@pkgs/secret-store-shared-ts/is-secret-store-error';
import { bootFatal, openSqlClientForBoot } from './boot-dependencies';
import { runWorkerHttp } from './worker-http';
import {
  corsAllowedOriginsForEnv,
  corsHeadersForRequest,
  fatalConfigResponse,
  handleHealthRequest,
  hidesErrorDetail,
  preflightResponse,
} from './worker-route-responses';
import { readinessTelemetry } from './worker-telemetry';

const CODE_FILE_PATH = 'apps/product-api-ts/src/readiness-fetch.ts';
const log = createLogger({
  name: 'server',
  now: readinessTelemetry.clock.now,
});

function createReadinessState() {
  let nonProdDbPolicyChecked = false;
  let productWarmStarted = false;
  return {
    isDbPolicyChecked: () => nonProdDbPolicyChecked,
    markDbPolicyChecked: () => {
      nonProdDbPolicyChecked = true;
    },
    claimProductWarm: (): boolean => {
      if (productWarmStarted) return false;
      productWarmStarted = true;
      return true;
    },
  };
}

const readinessState = createReadinessState();

function latchFatal(reason: string): void {
  if (bootFatal.markFatal()) {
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

async function warmProductAfterResponse(env: ApiWorkerEnv): Promise<void> {
  await new Promise<void>((resolve) => {
    readinessTelemetry.timers.setTimeout(resolve, 0);
  });
  try {
    const product = await import('./product-server');
    await product.warmProductApp(env);
  } catch (error: unknown) {
    log.warn('api boot ahead of the next request failed', { error });
  }
}

function scheduleWarmProduct(env: ApiWorkerEnv, ctx: ExecutionContext): void {
  if (!readinessState.claimProductWarm()) return;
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
    readinessTelemetry.clock.now
  );
  const databaseUrlOverride = readOptionalDatabaseUrlOverride(env);
  const dbUrl =
    databaseUrlOverride !== null && databaseUrlOverride.length > 0
      ? databaseUrlOverride
      : (await secretStore.getRequired(ApiSecretName.dbUrl)).readSecretValue();
  assert.nonEmptyString(dbUrl, 'DATABASE_URL must be a non-empty string');
  if (protection !== 'production' && !readinessState.isDbPolicyChecked()) {
    await assertNonProdDatabaseUrl(dbUrl, {
      surface: 'api-worker',
      protection,
    });
    readinessState.markDbPolicyChecked();
  }
  const apiUrlOverride = readOptionalApiUrlOverride(env);
  if (apiUrlOverride === null || apiUrlOverride.length === 0) {
    await secretStore.getRequired(ApiSecretName.apiUrl);
  }
  const { validateAppAuthConfig } = await import(
    '@libs/runtime-server-ts/app-auth-provider'
  );
  await validateAppAuthConfig({
    readSecret: (name) => readOptionalSecret(secretStore, name),
    isProduction: protection === 'production',
  });
  return { secretStore, databaseUrlOverride };
}

function handleFastFetchError(
  request: Request,
  env: ApiWorkerEnv,
  err: unknown
): Response {
  if (err instanceof ConfigurationError) {
    latchFatal(err.message);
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

function runTracedFastFetch(
  request: Request,
  env: ApiWorkerEnv,
  ctx: ExecutionContext,
  handle: (observedCtx: ExecutionContext) => Promise<Response>
): Promise<Response> {
  return runWorkerHttp(readinessTelemetry.http, env, ctx, (scopedCtx) =>
    readinessTelemetry.traceFetch({
      request,
      env,
      ctx: scopedCtx,
      codeFilePath: CODE_FILE_PATH,
      handle,
      onError: (err) => handleFastFetchError(request, env, err),
    })
  );
}

export function handleFastHealth(
  request: Request,
  env: ApiWorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  return runTracedFastFetch(request, env, ctx, async () => {
    const response = handleHealthRequest(request, '/api/health', env);
    assert.defined(
      response,
      'health response expected for GET/HEAD /api/health'
    );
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

async function runReadinessProbes(args: {
  readonly request: Request;
  readonly env: ApiWorkerEnv;
  readonly observedCtx: ExecutionContext;
  readonly validated: Awaited<ReturnType<typeof validateReadinessConfig>>;
}): Promise<Response> {
  const { request, env, observedCtx, validated } = args;
  const sqlClient = await readinessTelemetry.traceDbOpen(CODE_FILE_PATH, () =>
    openSqlClientForBoot({
      env,
      secretStore: validated.secretStore,
      databaseUrlOverride: validated.databaseUrlOverride,
      dbScope: appPostgresDbScope(),
      connections: 1,
      now: readinessTelemetry.clock.now,
    })
  );
  try {
    const pubsub =
      env.PUBSUB_HUB === undefined ? null : createHubPublisher(env.PUBSUB_HUB);
    const body = await readiness(
      {
        clock: readinessTelemetry.clock,
        timers: readinessTelemetry.timers,
        pubsub,
      },
      sqlClient
    );
    scheduleWarmProduct(env, observedCtx);
    const cors = corsHeadersForRequest(
      request,
      corsAllowedOriginsForEnv(env, request)
    );
    return new Response(JSON.stringify(body), {
      status: body.status === 'pass' ? 200 : 503,
      headers: { ...HEALTH_HEADERS, ...cors },
    });
  } finally {
    observedCtx.waitUntil(
      sqlClient
        .disconnect()
        .catch((error: unknown) =>
          readinessTelemetry.traceDbDisconnectError(CODE_FILE_PATH, error)
        )
    );
  }
}

export function handleFastReadiness(
  request: Request,
  env: ApiWorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  return runTracedFastFetch(request, env, ctx, async (observedCtx) => {
    if (bootFatal.isFatal()) return fatalConfigResponse(request, env);
    try {
      const validated = await validateReadinessConfig(env);
      return await runReadinessProbes({ request, env, observedCtx, validated });
    } catch (err: unknown) {
      if (isFatalConfigError(err)) {
        latchFatal(err instanceof Error ? err.message : String(err));
        return fatalConfigResponse(request, env);
      }
      throw err;
    }
  });
}
