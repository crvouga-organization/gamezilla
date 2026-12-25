import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  MAX_QUERY_BATCH,
  MAX_QUERY_BODY_BYTES,
} from '@pkgs/sync-engine-shared-ts/bounds';
import type {
  QueryRequestItem,
  QueryResponse,
} from '@pkgs/sync-engine-shared-ts/v2';

const QUERY_RESPONSE_STATUSES: ReadonlySet<unknown> = new Set([
  'ok',
  'unsupported',
  'retry_later',
  'not_modified',
  'denied',
]);

function isQueryResponse(value: unknown): value is QueryResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    'status' in value &&
    QUERY_RESPONSE_STATUSES.has(value.status)
  );
}

export function validateWireQueryBatch(
  responses: unknown,
  expectedLength: number
): readonly QueryResponse[] {
  if (!Array.isArray(responses)) {
    throw new Error(
      `query batch response not array: ${typeof responses} for ${expectedLength} requests`
    );
  }
  if (responses.length !== expectedLength) {
    throw new Error(
      `query batch response length mismatch: ${responses.length} responses for ${expectedLength} requests`
    );
  }
  if (!responses.every(isQueryResponse)) {
    throw new Error('query batch response has an entry with no known status');
  }
  return responses;
}

const encoder = new TextEncoder();
const EMPTY_BODY_BYTES = encoder.encode(
  JSON.stringify({ queries: [] })
).byteLength;

function protocolChunks(
  requests: readonly QueryRequestItem[]
): QueryRequestItem[][] {
  const chunks: QueryRequestItem[][] = [];
  let chunk: QueryRequestItem[] = [];
  let bytes = EMPTY_BODY_BYTES;
  for (const request of requests) {
    const size = encoder.encode(JSON.stringify(request)).byteLength;
    const full =
      chunk.length === MAX_QUERY_BATCH ||
      bytes + size + 1 > MAX_QUERY_BODY_BYTES;
    if (chunk.length > 0 && full) {
      chunks.push(chunk);
      chunk = [];
      bytes = EMPTY_BODY_BYTES;
    }
    bytes += size + (chunk.length > 0 ? 1 : 0);
    chunk.push(request);
  }
  if (chunk.length > 0) chunks.push(chunk);
  return chunks;
}

const MAX_CONCURRENT_BATCHES = 3;

export async function postQueryBatch(
  postQueries: (
    requests: readonly QueryRequestItem[]
  ) => Promise<readonly QueryResponse[]>,
  requests: readonly QueryRequestItem[]
): Promise<readonly QueryResponse[]> {
  if (requests.length === 0) return [];
  assert.ok(requests.length <= MAX_QUERY_BATCH * 256, 'query sweep batch cap');
  const chunks = protocolChunks(requests);
  if (chunks.length === 1 && chunks[0] !== undefined) {
    return validateWireQueryBatch(
      await postQueries(chunks[0]),
      chunks[0].length
    );
  }
  const out: (readonly QueryResponse[])[] = new Array(chunks.length);
  let nextIndex = 0;
  const workerCount = Math.min(MAX_CONCURRENT_BATCHES, chunks.length);
  const runWorker = async (): Promise<void> => {
    for (let step = 0; step < chunks.length; step++) {
      const index = nextIndex;
      if (index >= chunks.length) return;
      nextIndex += 1;
      const chunk = chunks[index];
      if (chunk === undefined) return;
      out[index] = validateWireQueryBatch(
        await postQueries(chunk),
        chunk.length
      );
    }
  };
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return out.flat();
}

function extractResponses(body: unknown): unknown {
  return typeof body === 'object' &&
    body !== null &&
    !Array.isArray(body) &&
    'responses' in body
    ? body.responses
    : undefined;
}

export async function postQueriesVia(
  postAuthedJson: (path: string, body: string) => Promise<unknown>,
  path: string,
  requests: readonly QueryRequestItem[]
): Promise<readonly QueryResponse[]> {
  return postQueryBatch(async (chunk) => {
    const body = await postAuthedJson(path, JSON.stringify({ queries: chunk }));
    return validateWireQueryBatch(extractResponses(body), chunk.length);
  }, requests);
}
