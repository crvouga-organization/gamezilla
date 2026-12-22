import '@libs/app-root-server-ts/install-native-als';

import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import type {
  ExecutionContext,
  ExportedHandler,
  ScheduledController,
} from '@libs/app-root-shared-ts/worker-handler';
import { wallClock } from '@pkgs/clock-shared-ts/wall';
import { BUG_REPORT_PATH } from '@pkgs/feedback-shared-ts/bug-report-path';
import {
  isPlacedRoundRequest,
  PLACED_ROUND_STATUS,
  runRoundInPlacedFetch,
} from './placed-schedule';
import {
  corsAllowedOriginsForEnv,
  preflightResponse,
} from './worker-route-responses';

export { PubSubHub } from './pubsub-hub';
export { RoomServer } from './room';

function isRootHealthRequest(pathname: string, method: string): boolean {
  if (pathname === '/api/health') return method === 'GET' || method === 'HEAD';
  if (pathname === '/api/health/ready' || pathname === '/api/pubsub/health') {
    return method === 'GET';
  }
  return false;
}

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
  return new Response(null, { status: PLACED_ROUND_STATUS });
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
      const { handleRootHealth } = await import('./root-health-boot');
      return handleRootHealth(request, pathname, env, ctx);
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
      return preflightResponse(request, corsAllowedOriginsForEnv(env, request));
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
    const product = await import('./product-server');
    return product.default.scheduled(controller, env, ctx);
  },
} satisfies ExportedHandler<ApiWorkerEnv>;
