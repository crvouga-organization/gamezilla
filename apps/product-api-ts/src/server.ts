import '@libs/app-root-server-ts/install-native-als';

import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import type {
  ExecutionContext,
  ExportedHandler,
  ScheduledController,
} from '@libs/app-root-shared-ts/worker-handler';
import { wallClock } from '@pkgs/clock-shared-ts/wall';
import { BUG_REPORT_PATH } from '@pkgs/feedback-shared-ts/bug-report';
import { isPlacedRoundRequest, runRoundInPlacedFetch } from './placed-schedule';

export { PubSubHub } from './pubsub-hub';
export { RoomServer } from './room';

async function runPlacedRound(
  env: ApiWorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  const product = await import('./product-server');
  await product.default.scheduled(
    { cron: '* * * * *', scheduledTime: wallClock.now(), noRetry: true },
    env,
    ctx
  );
  return new Response(null, { status: 204 });
}

function isBugReportPath(pathname: string): boolean {
  return (
    pathname === BUG_REPORT_PATH || pathname.startsWith(`${BUG_REPORT_PATH}/`)
  );
}

async function routeBugReport(
  request: Request,
  pathname: string,
  env: ApiWorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  const bugReport = await import('./root-bug-report-boot');
  if (pathname === BUG_REPORT_PATH && request.method === 'POST') {
    return bugReport.countedBugReportSend(request, env, ctx);
  }
  return bugReport.handleRootBugReport(request, env, ctx);
}

type FastRoute = 'health' | 'ready' | 'preflight';

function matchFastRoute(pathname: string, method: string): FastRoute | null {
  if (pathname === '/api/health' && (method === 'GET' || method === 'HEAD')) {
    return 'health';
  }
  if (pathname === '/api/health/ready' && method === 'GET') {
    return 'ready';
  }
  if (method === 'OPTIONS') {
    return 'preflight';
  }
  return null;
}

async function routeFast(
  route: FastRoute,
  request: Request,
  env: ApiWorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  const fast = await import('./readiness-fetch');
  if (route === 'health') return fast.handleFastHealth(request, env, ctx);
  if (route === 'ready') return fast.handleFastReadiness(request, env, ctx);
  return fast.handleFastPreflight(request, env, ctx);
}

export default {
  async fetch(
    request: Request,
    env: ApiWorkerEnv,
    ctx: ExecutionContext
  ): Promise<Response> {
    if (isPlacedRoundRequest(request)) return runPlacedRound(env, ctx);
    const { pathname } = new URL(request.url);
    if (isBugReportPath(pathname)) {
      return routeBugReport(request, pathname, env, ctx);
    }
    const fastRoute = matchFastRoute(pathname, request.method);
    if (fastRoute !== null) return routeFast(fastRoute, request, env, ctx);
    const product = await import('./product-server');
    return product.default.fetch(request, env, ctx);
  },
  async scheduled(
    controller: ScheduledController,
    env: ApiWorkerEnv,
    ctx: ExecutionContext
  ): Promise<void> {
    if (env.SELF !== undefined) return runRoundInPlacedFetch(env.SELF);
    const product = await import('./product-server');
    return product.default.scheduled(controller, env, ctx);
  },
} satisfies ExportedHandler<ApiWorkerEnv>;
