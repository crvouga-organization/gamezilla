import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import { createHubPublisher } from '@platform/pubsub-websocket-server/hub-publisher';
import { PUBSUB_HEALTH_TOPIC } from '@product/app-root-server/pubsub-health-topic';
import {
  HEALTH_HEADERS,
  readinessWithDatabase,
} from '@product/app-root-server/readiness';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import {
  assertSecretsEnvBinding,
  ConfigurationError,
  readDeploymentProtection,
  readOptionalDatabaseUrlOverride,
} from '@product/app-root-shared/env';
import type { ExecutionContext } from '@product/app-root-shared/worker-handler';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import {
  corsAllowedOriginsForEnv,
  corsHeadersForRequest,
  fatalConfigResponse,
  handleHealthRequest,
} from './worker-route-responses';
import type { DbOpenObserver } from './worker-telemetry';

type LoadReadinessDb = () => Promise<typeof import('./readiness-db')>;

const verifiedNonProdDbUrls = new Set<string>();
const passthroughDbOpen: DbOpenObserver = (work) => work();

async function runRootHealthHttp(
  env: ApiWorkerEnv,
  ctx: ExecutionContext,
  invoke: (ctx: ExecutionContext) => Promise<Response>
): Promise<Response> {
  if (readDeploymentProtection(env) === 'production') return invoke(ctx);
  const { runNonProdRootHealthHttp } = await import('./health-probe-support');
  return runNonProdRootHealthHttp({
    http: createGlobalHttpClient(),
    env,
    ctx,
    invoke,
  });
}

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
  const { traceRootHealthFetch } = await import('./health-probe-support');
  return traceRootHealthFetch({
    http: createGlobalHttpClient(),
    request,
    env,
    ctx,
    run,
  });
}

async function verifyNonProdDatabaseUrl(
  databaseUrl: string,
  env: ApiWorkerEnv
): Promise<void> {
  const protection = readDeploymentProtection(env);
  if (protection === 'production') return;
  const cacheKey = `${protection}:${databaseUrl}`;
  if (verifiedNonProdDbUrls.has(cacheKey)) return;
  const { assertNonProdDatabaseUrl } = await import('./health-probe-support');
  await assertNonProdDatabaseUrl(databaseUrl, {
    surface: 'api-worker',
    protection,
  });
  verifiedNonProdDbUrls.add(cacheKey);
}

function resolveReadinessInputs(env: ApiWorkerEnv):
  | {
      readonly ok: true;
      readonly databaseUrl: string;
    }
  | { readonly ok: false } {
  try {
    assertSecretsEnvBinding(env);
    const databaseUrl = readOptionalDatabaseUrlOverride(env);
    if (databaseUrl === null) return { ok: false };
    return { ok: true, databaseUrl };
  } catch (error: unknown) {
    if (error instanceof ConfigurationError) {
      return { ok: false };
    }
    throw error;
  }
}

async function respondToReadiness(args: {
  readonly request: Request;
  readonly env: ApiWorkerEnv;
  readonly ctx: ExecutionContext;
  readonly observeDbOpen: DbOpenObserver;
  readonly preloadDb?: LoadReadinessDb;
}): Promise<Response> {
  const { request, env, ctx, observeDbOpen, preloadDb } = args;
  const inputs = resolveReadinessInputs(env);
  if (!inputs.ok) return fatalConfigResponse(request, env);
  await verifyNonProdDatabaseUrl(inputs.databaseUrl, env);
  const dbScope = appPostgresDbScope();
  const pubsub =
    env.PUBSUB_HUB === undefined ? null : createHubPublisher(env.PUBSUB_HUB);
  const loadReadinessDb: LoadReadinessDb =
    preloadDb ?? (() => import('./readiness-db'));
  const body = await readinessWithDatabase(
    { clock: wallClock, timers: wallTimers, pubsub },
    async () => {
      const { openReadinessSqlClient } = await loadReadinessDb();
      const db = await observeDbOpen(() =>
        openReadinessSqlClient({
          env,
          databaseUrl: inputs.databaseUrl,
          dbScope,
        })
      );
      return {
        db,
        release: () => {
          ctx.waitUntil(db.disconnect().catch(() => undefined));
        },
      };
    },
    { prepareDb: loadReadinessDb }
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

type RootHealthRequest = {
  readonly request: Request;
  readonly pathname: string;
  readonly env: ApiWorkerEnv;
  readonly ctx: ExecutionContext;
  readonly preloadDb?: LoadReadinessDb;
};

export function handleRootHealth(args: RootHealthRequest): Promise<Response> {
  const { request, pathname, env, ctx, preloadDb } = args;
  return runRootHealthHttp(env, ctx, (scopedCtx) =>
    withOptionalTrace(request, env, scopedCtx, async (tracedCtx, observe) => {
      const liveness = handleHealthRequest(request, pathname, env);
      if (liveness !== null) return liveness;
      if (pathname === '/api/health/ready') {
        return respondToReadiness({
          request,
          env,
          ctx: tracedCtx,
          observeDbOpen: observe,
          ...(preloadDb === undefined ? {} : { preloadDb }),
        });
      }
      return respondToPubSubHealth(request, env);
    })
  );
}
