// @io-wall-ok random

import { PUBSUB_HEALTH_TOPIC } from '@libs/app-root-server-ts/pubsub-health-topic';
import {
  HEALTH_HEADERS,
  readinessWithDatabase,
} from '@libs/app-root-server-ts/readiness';
import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import {
  assertSecretsEnvBinding,
  ConfigurationError,
  readDeploymentProtection,
  readOptionalDatabaseUrlOverride,
  workerEnvToSecretRecord,
} from '@libs/app-root-shared-ts/env';
import { ApiSecretName } from '@libs/app-root-shared-ts/secret-names';
import { createApiSecretStore } from '@libs/app-root-shared-ts/secret-store';
import type { ExecutionContext } from '@libs/app-root-shared-ts/worker-handler';
import { assertNonProdDatabaseUrl } from '@libs/db-shared-ts/database-url-policy';
import { appPostgresDbScope } from '@libs/db-shared-ts/scope';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import { createScopedHttpClient } from '@pkgs/http-client-shared-ts/scoped-http-client';
import { createHubPublisher } from '@pkgs/pubsub-websocket-server-ts/hub-publisher';
import { isSecretStoreError } from '@pkgs/secret-store-shared-ts/is-secret-store-error';
import { runWorkerHttp } from './worker-http';
import {
  corsAllowedOriginsForEnv,
  corsHeadersForRequest,
  fatalConfigResponse,
  handleHealthRequest,
} from './worker-route-responses';
import type { DbOpenObserver } from './worker-telemetry';

const rootHealthHttp = createScopedHttpClient(createGlobalHttpClient());
const verifiedNonProdDbUrls = new Set<string>();
const passthroughDbOpen: DbOpenObserver = (work) => work();

async function withOptionalTrace(
  request: Request,
  env: ApiWorkerEnv,
  ctx: ExecutionContext,
  run: (
    ctx: ExecutionContext,
    observeDbOpen: DbOpenObserver
  ) => Promise<Response>
): Promise<Response> {
  if (!request.headers.has('traceparent')) {
    return run(ctx, passthroughDbOpen);
  }
  const { ensureWorkerTelemetry } = await import('./worker-telemetry');
  const telemetry = ensureWorkerTelemetry(
    env,
    () => crypto.randomUUID(),
    rootHealthHttp
  );
  if (telemetry.traceFetch === undefined) {
    return run(ctx, passthroughDbOpen);
  }
  return telemetry.traceFetch({
    request,
    ctx,
    codeFilePath: 'apps/product-api-ts/src/root-health-boot.ts',
    run,
  });
}

async function resolveReadinessDatabaseUrl(
  env: ApiWorkerEnv,
  secretStore: ReturnType<typeof createApiSecretStore>
): Promise<string> {
  const override = readOptionalDatabaseUrlOverride(env);
  if (override !== null) return override;
  return (await secretStore.getRequired(ApiSecretName.dbUrl)).readSecretValue();
}

async function verifyNonProdDatabaseUrl(
  databaseUrl: string,
  env: ApiWorkerEnv
): Promise<void> {
  const protection = readDeploymentProtection(env);
  if (protection === 'production') return;
  const cacheKey = `${protection}:${databaseUrl}`;
  if (verifiedNonProdDbUrls.has(cacheKey)) return;
  await assertNonProdDatabaseUrl(databaseUrl, {
    surface: 'api-worker',
    protection,
  });
  verifiedNonProdDbUrls.add(cacheKey);
}

async function resolveReadinessInputs(env: ApiWorkerEnv): Promise<
  | {
      readonly ok: true;
      readonly secretStore: ReturnType<typeof createApiSecretStore>;
      readonly databaseUrl: string;
    }
  | { readonly ok: false }
> {
  try {
    assertSecretsEnvBinding(env);
    const secretStore = createApiSecretStore(
      workerEnvToSecretRecord(env),
      wallClock.now
    );
    const databaseUrl = await resolveReadinessDatabaseUrl(env, secretStore);
    return { ok: true, secretStore, databaseUrl };
  } catch (error: unknown) {
    if (error instanceof ConfigurationError || isSecretStoreError(error)) {
      return { ok: false };
    }
    throw error;
  }
}

async function respondToReadiness(
  request: Request,
  env: ApiWorkerEnv,
  ctx: ExecutionContext,
  observeDbOpen: DbOpenObserver
): Promise<Response> {
  const inputs = await resolveReadinessInputs(env);
  if (!inputs.ok) return fatalConfigResponse(request, env);
  await verifyNonProdDatabaseUrl(inputs.databaseUrl, env);
  const { openSqlClientForBoot } = await import('./boot-dependencies');
  const dbScope = appPostgresDbScope();
  const pubsub =
    env.PUBSUB_HUB === undefined ? null : createHubPublisher(env.PUBSUB_HUB);
  const body = await readinessWithDatabase(
    { clock: wallClock, timers: wallTimers, pubsub },
    async () => {
      const db = await observeDbOpen(() =>
        openSqlClientForBoot({
          env,
          secretStore: inputs.secretStore,
          databaseUrlOverride: inputs.databaseUrl,
          dbScope,
          connections: 1,
          now: wallClock.now,
        })
      );
      return {
        db,
        release: () => {
          ctx.waitUntil(db.disconnect().catch(() => undefined));
        },
      };
    }
  );
  const cors = corsHeadersForRequest(
    request,
    corsAllowedOriginsForEnv(env, request)
  );
  return new Response(JSON.stringify(body), {
    status: body.status === 'pass' ? 200 : 503,
    headers: {
      ...HEALTH_HEADERS,
      'X-Content-Type-Options': 'nosniff',
      ...cors,
    },
  });
}

async function respondToPubSubHealth(
  request: Request,
  env: ApiWorkerEnv
): Promise<Response> {
  const cors = corsHeadersForRequest(
    request,
    corsAllowedOriginsForEnv(env, request)
  );
  if (env.PUBSUB_HUB === undefined) {
    return new Response(JSON.stringify({ error: 'unavailable' }), {
      status: 503,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...cors,
      },
    });
  }
  try {
    await createHubPublisher(env.PUBSUB_HUB).publish(PUBSUB_HEALTH_TOPIC, {
      ok: true,
    });
  } catch {
    return new Response(JSON.stringify({ error: 'unavailable' }), {
      status: 503,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...cors,
      },
    });
  }
  return new Response(null, {
    status: 204,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...cors,
    },
  });
}

export function handleRootHealth(
  request: Request,
  pathname: string,
  env: ApiWorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  return runWorkerHttp(rootHealthHttp, env, ctx, (scopedCtx) =>
    withOptionalTrace(request, env, scopedCtx, async (tracedCtx, observe) => {
      const liveness = handleHealthRequest(request, pathname, env);
      if (liveness !== null) return liveness;
      if (pathname === '/api/health/ready') {
        return respondToReadiness(request, env, tracedCtx, observe);
      }
      return respondToPubSubHealth(request, env);
    })
  );
}
