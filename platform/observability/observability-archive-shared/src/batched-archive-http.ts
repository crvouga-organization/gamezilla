import { assert } from '@platform/assert-shared/singleton';
import type { HttpClient } from '@platform/http-client-shared/types';
import { OTLP_ARCHIVE_URLS } from './otlp-archive-sink';

export const TELEMETRY_BATCH_PATH = '/__telemetry/batch';

export type BatchedSignal = 'traces' | 'logs';
export type BatchUrgency = 'prompt' | 'spaced';

function signalOfArchiveUrl(url: string): BatchedSignal | null {
  if (url === OTLP_ARCHIVE_URLS.traces) return 'traces';
  return url === OTLP_ARCHIVE_URLS.logs ? 'logs' : null;
}

export function createBatchedArchiveHttp(options: {
  readonly batcher: (request: Request) => Promise<Response>;
  readonly archive: HttpClient;
  readonly urgency: BatchUrgency;
}): HttpClient {
  assert.defined(options.batcher, 'batched archive requires a batcher');
  return {
    async fetch(input, init) {
      const url = input instanceof Request ? input.url : String(input);
      const signal = signalOfArchiveUrl(url);
      if (signal === null) return options.archive.fetch(input, init);
      const request = new Request(input, init);
      const body = await request.arrayBuffer();
      const send = (target: string) =>
        new Request(target, {
          method: request.method,
          headers: { 'content-type': 'application/json' },
          ...(body.byteLength === 0 ? {} : { body }),
        });
      const askBatcher = async () =>
        options.batcher(
          send(
            `https://telemetry-batch.invalid${TELEMETRY_BATCH_PATH}?signal=${signal}&urgency=${options.urgency}`
          )
        );
      const batched = await askBatcher().catch(() => null);
      if (batched !== null && batched.status < 500) return batched;
      await batched?.body?.cancel();
      return options.archive.fetch(send(url));
    },
  };
}
