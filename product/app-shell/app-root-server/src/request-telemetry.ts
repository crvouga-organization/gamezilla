import { stampConnectionPlace } from '@product/app-root-shared/stamp-connection-place';
import {
  ROUTE_GROUPS,
  requestGroupOf,
} from '@product/infra-observability-shared/route-groups';
import { context, SpanKind, SpanStatusCode } from '@opentelemetry/api';
import { ATTR } from '@platform/observability-shared/attributes';
import {
  currentCorrelation,
  deserializeTraceContext,
} from '@platform/observability-shared/correlation';
import { createHttpMetrics } from '@platform/observability-shared/http-metrics';
import { withIdentityScope } from '@platform/observability-shared/identity-scope';
import { withSpan } from '@platform/observability-shared/span';
import type { MiddlewareHandler } from 'hono';
import { routePath } from 'hono/route';

const requestTraceIds = new WeakMap<Request, string>();

export function takeRequestTraceId(request: Request): string | undefined {
  const traceId = requestTraceIds.get(request);
  requestTraceIds.delete(request);
  return traceId;
}

export function createRequestTelemetryMiddleware(
  now: () => number
): MiddlewareHandler {
  const record = createHttpMetrics(ROUTE_GROUPS);
  return async (c, next) => {
    const started = now();
    const traceparent = c.req.header('traceparent');
    const parent =
      traceparent === undefined
        ? undefined
        : deserializeTraceContext(traceparent);
    const run = () =>
      withSpan(
        'http.server.request',
        async (span) => {
          stampConnectionPlace(span, c.req.raw);
          requestTraceIds.set(c.req.raw, span.spanContext().traceId);
          await next();
          if (c.res.status >= 500) {
            span.setStatus({ code: SpanStatusCode.ERROR });
          }
          span.setAttribute(ATTR.HTTP_ROUTE, routePath(c));
          span.setAttribute(ATTR.HTTP_RESPONSE_STATUS_CODE, c.res.status);
          const outgoing = currentCorrelation().traceparent;
          if (outgoing !== undefined) c.header('traceparent', outgoing);
          requestTraceIds.delete(c.req.raw);
        },
        {
          [ATTR.HTTP_REQUEST_METHOD]: c.req.method,
          [ATTR.CODE_FILE_PATH]:
            'product/app-shell/app-root-server/src/request-telemetry.ts',
          [ATTR.CODE_FUNCTION_NAME]: 'createRequestTelemetryMiddleware',
        },
        { kind: SpanKind.SERVER }
      );
    try {
      return await (parent === undefined
        ? withIdentityScope(run)
        : context.with(parent, () => withIdentityScope(run)));
    } finally {
      record({
        method: c.req.method,
        status: c.res.status,
        durationMs: now() - started,
        routeGroup: requestGroupOf(routePath(c), c.req.header('user-agent')),
      });
    }
  };
}
