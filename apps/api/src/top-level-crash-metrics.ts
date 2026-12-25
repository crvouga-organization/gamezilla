import type { Logger } from '@platform/logger-shared/logger';
import { createHttpMetrics } from '@platform/observability-shared/http-metrics';
import {
  ROUTE_GROUPS,
  requestGroupOf,
} from '@product/infra-observability-shared/route-groups';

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
