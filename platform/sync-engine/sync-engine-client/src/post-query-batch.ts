import type {
  QueryRequestItem,
  QueryResponse,
} from '@platform/sync-engine-shared/v2';

import {
  extractResponses,
  validateWireQueryBatch,
} from '@platform/sync-engine-wire-client/query-wire-response';
import {
  encodedQuery,
  queryChunks,
} from '@platform/sync-engine-wire-client/sync-wire-client';

export { validateWireQueryBatch } from '@platform/sync-engine-wire-client/query-wire-response';

const MAX_CONCURRENT_BATCHES = 3;

async function sendChunks(
  postQueries: (
    requests: readonly QueryRequestItem[]
  ) => Promise<readonly QueryResponse[]>,
  chunks: readonly (readonly QueryRequestItem[])[]
): Promise<readonly QueryResponse[]> {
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

export async function postQueryBatch(
  postQueries: (
    requests: readonly QueryRequestItem[]
  ) => Promise<readonly QueryResponse[]>,
  requests: readonly QueryRequestItem[]
): Promise<readonly QueryResponse[]> {
  return sendChunks(postQueries, await queryChunks(requests));
}

export async function postQueriesVia(
  postAuthedJson: (
    path: string,
    body: string,
    count: number
  ) => Promise<unknown>,
  path: string,
  requests: readonly QueryRequestItem[]
): Promise<readonly QueryResponse[]> {
  return sendChunks(
    async (chunk) => {
      const body = await postAuthedJson(
        path,
        encodedQuery(chunk),
        chunk.length
      );
      return validateWireQueryBatch(extractResponses(body), chunk.length);
    },
    await queryChunks(requests, true)
  );
}
