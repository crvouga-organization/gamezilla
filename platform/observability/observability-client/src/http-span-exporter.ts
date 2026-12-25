import { ExportResultCode } from '@opentelemetry/core';
import { JsonTraceSerializer } from '@opentelemetry/otlp-transformer';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace-base';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';

const MAX_SPAN_EXPORT_BYTES = 64 * 1024 * 1024;

export function createHttpSpanExporter(args: {
  readonly url: string;
  readonly http: HttpClient;
}): SpanExporter {
  const active = new Set<AbortController>();
  let closed = false;
  return {
    export(spans: ReadableSpan[], callback) {
      const body = JsonTraceSerializer.serializeRequest(spans);
      if (closed || body === undefined) {
        callback({ code: ExportResultCode.FAILED });
        return;
      }
      assert.inRange(
        body.byteLength,
        0,
        MAX_SPAN_EXPORT_BYTES,
        'span export payload exceeds maximum byte size'
      );
      const requestBody = new ArrayBuffer(body.byteLength);
      new Uint8Array(requestBody, 0, body.byteLength).set(body);
      const abort = new AbortController();
      active.add(abort);
      void args.http
        .fetch(args.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: requestBody,
          signal: abort.signal,
        })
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
