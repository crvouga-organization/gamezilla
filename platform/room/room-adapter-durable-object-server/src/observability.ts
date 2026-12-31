import type { Link, Span } from '@opentelemetry/api';
import {
  context,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
} from '@opentelemetry/api';
import { Assert } from '@platform/assert-shared/assert';
import { extractRequestContext } from '@platform/observability-server/worker-worker';
import { ATTR } from '@platform/observability-shared/attributes';
import {
  linkFromTraceparent,
  serializeTraceContext,
} from '@platform/observability-shared/correlation';
import {
  recordStructuredError,
  recordStructuredLog,
} from '@platform/observability-shared/log';
import { recordException, withSpan } from '@platform/observability-shared/span';
import type {
  RoomUsageSink,
  RoomUsageSummary,
} from '@platform/room-adapter-durable-object-shared/types';

import type { WsMeta } from './hibernation-restore';

const crash: Assert = Assert.crash();
const LOGGER_NAME = 'room-adapter.durable-object';

export function currentTraceparent(): string | null {
  return serializeTraceContext() ?? null;
}

export function emitRoomUsageSummary(
  summary: RoomUsageSummary,
  sink?: RoomUsageSink | undefined
): void {
  crash.nonEmptyString(
    summary.moduleName,
    'room usage summary moduleName must be non-empty'
  );
  crash.nonNegativeInteger(
    summary.storageWrites,
    'room usage summary storageWrites must be a non-negative integer'
  );
  crash.nonNegativeInteger(
    summary.storageReads,
    'room usage summary storageReads must be a non-negative integer'
  );
  crash.nonNegativeInteger(
    summary.connectionsOpened,
    'room usage summary connectionsOpened must be a non-negative integer'
  );
  crash.nonNegativeInteger(
    summary.commandsHandled,
    'room usage summary commandsHandled must be a non-negative integer'
  );
  crash.nonNegativeInteger(
    summary.hibernationRestores,
    'room usage summary hibernationRestores must be a non-negative integer'
  );
  crash.ok(
    Number.isFinite(summary.awakeMs) && summary.awakeMs >= 0,
    'room usage summary awakeMs must be a finite non-negative number'
  );
  if (sink !== undefined) {
    sink(summary);
    return;
  }
  recordStructuredLog({
    severity: 'info',
    loggerName: `${LOGGER_NAME}.usage`,
    message: JSON.stringify(summary),
    context: { [ATTR.APP_ROOM_MODULE]: summary.moduleName },
  });
}

export function recordSocketFailure(error: unknown, operation: string): void {
  recordStructuredError(
    error instanceof Error ? error : new Error(String(error)),
    `${LOGGER_NAME}.${operation}`
  );
}

type UpgradeDetails = {
  readonly moduleName: string;
  readonly topic: string;
};

export function observeRoomLiveError(
  error: unknown,
  moduleName: string
): Promise<void> {
  return withSpan(
    'room.live.failure',
    async (span) => {
      const exception =
        error instanceof Error ? error : new Error(String(error));
      recordException(span, exception);
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: exception.message,
      });
    },
    { [ATTR.APP_ROOM_MODULE]: moduleName }
  );
}

export async function observeRoomUpgrade(
  request: Request,
  details: UpgradeDetails,
  run: (span: Span) => Promise<Response>
): Promise<Response> {
  return context.with(extractRequestContext(request.headers), () =>
    withSpan(
      'room.websocket.upgrade',
      async (span) => {
        const response = await run(span);
        span.setAttribute(ATTR.HTTP_RESPONSE_STATUS_CODE, response.status);
        span.setAttribute(
          ATTR.APP_ROOM_OUTCOME,
          response.status === 101 ? 'accepted' : 'rejected'
        );
        return response;
      },
      {
        [ATTR.HTTP_REQUEST_METHOD]: request.method,
        [ATTR.HTTP_ROUTE]: '/room',
        [ATTR.APP_ROOM_MODULE]: details.moduleName,
        [ATTR.APP_ROOM_TOPIC]: details.topic,
      },
      { kind: SpanKind.SERVER }
    )
  );
}

export async function observeRoomMessage<Identity>(
  meta: WsMeta<Identity>,
  messageBytes: number,
  run: (span: Span) => Promise<void>
): Promise<void> {
  await withLinkedSocketContext(meta.traceparent, (links) =>
    withSpan(
      'room.websocket.message',
      run,
      socketAttributes(meta, {
        [ATTR.APP_ROOM_MESSAGE_BYTES]: messageBytes,
      }),
      { kind: SpanKind.CONSUMER, links }
    )
  );
}

export async function observeRoomError<Identity>(
  meta: WsMeta<Identity>,
  error: unknown,
  run: () => void
): Promise<void> {
  await withLinkedSocketContext(meta.traceparent, (links) =>
    withSpan(
      'room.websocket.error',
      (span) => {
        const exception =
          error instanceof Error ? error : new Error(String(error));
        recordException(span, exception);
        span.setStatus({
          code: SpanStatusCode.ERROR,
          message: exception.message,
        });
        span.setAttribute(ATTR.APP_ROOM_OUTCOME, 'error');
        run();
      },
      socketAttributes(meta),
      { kind: SpanKind.CONSUMER, links }
    )
  );
}

function socketAttributes<Identity>(
  meta: WsMeta<Identity>,
  extra: { readonly [ATTR.APP_ROOM_MESSAGE_BYTES]?: number } = {}
) {
  return {
    [ATTR.USER_ID]: meta.identityRaw,
    [ATTR.APP_ROOM_CONNECTION_ID]: meta.id,
    [ATTR.APP_ROOM_MODULE]: meta.moduleName,
    [ATTR.APP_ROOM_TOPIC]: meta.topic,
    ...extra,
  };
}

function withLinkedSocketContext<T>(
  traceparent: string | null,
  run: (links: Link[]) => T
): T {
  const link =
    traceparent === null ? undefined : linkFromTraceparent(traceparent);
  return context.with(ROOT_CONTEXT, () =>
    run(link === undefined ? [] : [link])
  );
}
