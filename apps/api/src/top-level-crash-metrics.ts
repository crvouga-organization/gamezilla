import {
  ROUTE_GROUPS,
  requestGroupOf,
} from '@libs/observability-shared-ts/route-groups';
import type { Logger } from '@pkgs/logger-shared-ts/logger';
import { createHttpMetrics } from '@pkgs/observability-root-shared-ts/http-metrics';

const topLevelHttpMetrics: {
  record?: ReturnType<typeof createHttpMetrics<(typeof ROUTE_GROUPS)[number]>>;
} = {};

export function recordTopLevelServerCrash(request: Request, log: Logger): void {
  try {
    const record = (topLevelHttpMetrics.record ??=
      createHttpMetrics(ROUTE_GROUPS));
    record({
      method: request.method,
      status: 500,
      durationMs: 0,
      routeGroup: requestGroupOf(
        new URL(request.url).pathname,
        request.headers.get('user-agent') ?? undefined
      ),
    });
  } catch (error: unknown) {
    log.warn('top-level server crash metric failed', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
