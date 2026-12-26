import { ExportResultCode } from '@opentelemetry/core';
import { JsonTraceSerializer } from '@opentelemetry/otlp-transformer';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace-base';
import { assert } from '@platform/assert-shared/singleton';
import {
  type OtlpTransport,
  postOtlp,
} from '@platform/observability-runtime-shared/http-otlp-exporter';

const MAX_SPAN_EXPORT_BYTES = 64 * 1024 * 1024;

export function createHttpSpanExporter(args: {
  readonly url: string;
  readonly http: OtlpTransport<ReadableSpan[]>;
}): SpanExporter {
  const active = new Set<AbortController>();
  let closed = false;
  return {
    export(spans: ReadableSpan[], callback) {
      if (closed) {
        callback({ code: ExportResultCode.FAILED });
        return;
      }
      const abort = new AbortController();
      active.add(abort);
      void postOtlp(
        {
          http: args.http,
          payload: spans,
          serializer: JsonTraceSerializer,
          signal: abort.signal,
        },
        (body) => {
          assert.inRange(
            body.byteLength,
            0,
            MAX_SPAN_EXPORT_BYTES,
            'span export payload exceeds maximum byte size'
          );
          return args.http.fetch(args.url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body,
            signal: abort.signal,
          });
        }
      )
        .then(async (response) => {
          await response.body?.cancel();
          callback({
            code: response.ok
              ? ExportResultCode.SUCCESS
              : ExportResultCode.FAILED,
          });
        })
        .catch((error: unknown) => {
          callback({
            code: ExportResultCode.FAILED,
            error: error instanceof Error ? error : new Error(String(error)),
          });
        })
        .finally(() => active.delete(abort));
    },
    shutdown() {
      closed = true;
      for (const abort of [...active]) abort.abort();
      active.clear();
      return Promise.resolve();
    },
  };
}
