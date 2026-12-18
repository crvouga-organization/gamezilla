import '@libs/app-root-server-ts/install-native-als';

import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import type {
  ExecutionContext,
  ExportedHandler,
  ScheduledController,
} from '@libs/app-root-shared-ts/worker-handler';
import { wallClock } from '@pkgs/clock-shared-ts/wall';
import { BUG_REPORT_PATH } from '@pkgs/feedback-shared-ts/bug-report-path';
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

export default {
  async fetch(
    request: Request,
    env: ApiWorkerEnv,
    ctx: ExecutionContext
  ): Promise<Response> {
    if (isPlacedRoundRequest(request)) return runPlacedRound(env, ctx);
    const { pathname } = new URL(request.url);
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
    if (
      pathname === '/api/health' &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      const { handleFastHealth } = await import('./worker-readiness');
      return handleFastHealth(request, env, ctx);
    }
    if (pathname === '/api/health/ready' && request.method === 'GET') {
      const { handleFastReadiness } = await import('./worker-readiness');
      return handleFastReadiness(request, env, ctx);
    }
    if (request.method === 'OPTIONS') {
      const { handleFastPreflight } = await import('./worker-readiness');
      return handleFastPreflight(request, env, ctx);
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
