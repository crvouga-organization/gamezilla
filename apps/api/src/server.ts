import '@product/app-root-server/install-native-als';

import { wallClock } from '@platform/clock-shared/wall';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import { readDeploymentProtection } from '@product/app-root-shared/env';
import type {
  ExecutionContext,
  ExportedHandler,
  ScheduledController,
} from '@product/app-root-shared/worker-handler';
import { BUG_REPORT_PATH } from '@product/feedback-shared/bug-report-path';
import {
  isPlacedRoundRequest,
  PLACED_ROUND_STATUS,
  runRoundInPlacedFetch,
} from './placed-schedule';
import {
  corsAllowedOriginsForEnv,
  handleHealthRequest,
  preflightResponse,
} from './worker-route-responses';

export { PubSubHub } from './lazy-pubsub-hub';
export { RoomServer } from './room';

function isLichessExport(pathname: string, method: string): boolean {
  return pathname === '/api/lichess-export' && method === 'POST';
}

function isRootHealthRequest(pathname: string, method: string): boolean {
  if (pathname === '/api/health') return method === 'GET' || method === 'HEAD';
  if (pathname === '/api/health/ready' || pathname === '/api/pubsub/health') {
    return method === 'GET';
  }
  return false;
}

async function warmProductServer(env: ApiWorkerEnv): Promise<void> {
  const product = await import('./product-server');
  await product.warmProductApp(env);
}

function isProductionUntracedHealth(
  request: Request,
  pathname: string,
  env: ApiWorkerEnv
): boolean {
  if (pathname !== '/api/health' || request.headers.has('traceparent')) {
    return false;
  }
  try {
    return readDeploymentProtection(env) === 'production';
  } catch {
    return false;
  }
}

async function warmReadinessModules(): Promise<void> {
  await Promise.all([import('./root-health-boot'), import('./readiness-db')]);
}

async function runPlacedRound(
  env: ApiWorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  await warmReadinessModules();
  const product = await import('./product-server');
  await product.default.scheduled(
    { cron: '* * * * *', scheduledTime: wallClock.now(), noRetry: true },
    env,
    ctx
  );
  return new Response(null, { status: PLACED_ROUND_STATUS });
}

async function dispatchRootHealth(
  request: Request,
  pathname: string,
  env: ApiWorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  if (isProductionUntracedHealth(request, pathname, env)) {
    const liveness = handleHealthRequest(request, pathname, env);
    if (liveness !== null) return liveness;
  }
  if (pathname === '/api/health/ready') {
    const dbModule = import('./readiness-db');
    void dbModule.catch(() => undefined);
    const { handleRootHealth } = await import('./root-health-boot');
    return handleRootHealth({
      request,
      pathname,
      env,
      ctx,
      preloadDb: () => dbModule,
    });
  }
  const { handleRootHealth } = await import('./root-health-boot');
  return handleRootHealth({ request, pathname, env, ctx });
}

export default {
  async fetch(
    request: Request,
    env: ApiWorkerEnv,
    ctx: ExecutionContext
  ): Promise<Response> {
    if (isPlacedRoundRequest(request)) return runPlacedRound(env, ctx);
    const { pathname } = new URL(request.url);
    if (isRootHealthRequest(pathname, request.method)) {
      return dispatchRootHealth(request, pathname, env, ctx);
    }
    if (isLichessExport(pathname, request.method)) {
      const { lichessExport } = await import('./lichess-export');
      return lichessExport(request, env);
    }
    if (pathname === BUG_REPORT_PATH && request.method === 'POST') {
      const { countedBugReportSend } = await import('./root-bug-report-boot');
      return countedBugReportSend(request, env, ctx);
    }
    if (
      pathname === BUG_REPORT_PATH ||
      pathname.startsWith(`${BUG_REPORT_PATH}/`)
    ) {
      const { handleRootBugReport } = await import('./root-bug-report-boot');
      return handleRootBugReport(request, env, ctx);
    }
    if (request.method === 'OPTIONS') {
      const preflight = preflightResponse(
        request,
        corsAllowedOriginsForEnv(env, request)
      );
      if (preflight.ok) {
        ctx.waitUntil(warmProductServer(env).catch(() => undefined));
      }
      return preflight;
    }
    const product = await import('./product-server');
    return product.default.fetch(request, env, ctx);
  },
  async scheduled(
    controller: ScheduledController,
    env: ApiWorkerEnv,
    ctx: ExecutionContext
  ): Promise<void> {
    if (env.SELF !== undefined) return runRoundInPlacedFetch(env.SELF);
    await warmReadinessModules();
    const product = await import('./product-server');
    await product.default.scheduled(controller, env, ctx);
  },
} satisfies ExportedHandler<ApiWorkerEnv>;
