import { type ActorRef, openRemoteActor } from '@platform/actor-shared/actor';
import { assert } from '@platform/assert-shared/singleton';
import {
  MAX_QUERY_BATCH,
  type MutationRequestItem,
  type QueryRequestItem,
} from '@platform/sync-engine-shared/v2';
import { raceUntilAborted } from '@platform/sync-engine-snapshots-client/race-until-aborted';
import { SyncHttpPayloadTooLargeError } from './sync-http-payload-too-large-error';
import { SyncHttpRateLimitError } from './sync-http-rate-limit-error';
import { processWire, syncWire } from './sync-wire';

type Task = Parameters<typeof processWire>[0];
type Result = Awaited<ReturnType<typeof processWire>>;
const runtime: { worker?: ActorRef<Task, Result> } = {};

async function run(task: Task, signal?: AbortSignal): Promise<Result> {
  signal?.throwIfAborted();
  const actor = runtime.worker ?? openRemoteActor(syncWire);
  if (!actor) return processWire(task);
  try {
    runtime.worker = actor;
    return await actor.ask(task, signal ? { signal } : undefined);
  } catch {
    signal?.throwIfAborted();
    if (runtime.worker === actor && actor.pending() === 0) {
      actor.stop();
      delete runtime.worker;
    }
  }
  return processWire(task);
}

const bodies = new WeakMap<readonly unknown[], string>();

export async function queryChunks(
  rows: readonly QueryRequestItem[],
  reuse = false
) {
  if (rows.length === 0) return [];
  assert.ok(rows.length <= MAX_QUERY_BATCH * 256, 'query sweep batch cap');
  if (reuse && bodies.has(rows)) return [rows];
  const result = await run({ kind: 'queries', rows });
  if (result.kind !== 'queries') throw new Error('Invalid query plan');
  let offset = 0;
  const chunks = result.chunks.map(({ count, body }) => {
    assert.ok(count > 0 && count <= MAX_QUERY_BATCH, 'query chunk count');
    const chunk = rows.slice(offset, offset + count);
    offset += count;
    bodies.set(chunk, body);
    return chunk;
  });
  assert.equals(offset, rows.length, 'query plan length');
  return chunks;
}

export function encodedQuery(rows: readonly QueryRequestItem[]): string {
  const body = bodies.get(rows);
  assert.defined(body, 'query body prepared');
  return body;
}

export async function prepareUpload(
  rows: readonly MutationRequestItem[],
  signal: AbortSignal | null
) {
  const result = await raceUntilAborted(
    run({ kind: 'mutations', rows, fit: true }, signal ?? undefined),
    signal
  );
  if (result === null) return null;
  if (result.kind !== 'mutations') throw new Error('Invalid mutation plan');
  const { count, body } = result.chunk;
  assert.ok(count >= 0 && count <= rows.length, 'upload plan length');
  const batch = rows.slice(0, count);
  bodies.set(batch, body);
  return batch;
}

export async function encodedUpload(rows: readonly MutationRequestItem[]) {
  const prepared = bodies.get(rows);
  if (prepared !== undefined) return prepared;
  const result = await run({ kind: 'mutations', rows, fit: false });
  if (result.kind !== 'mutations' || result.chunk.count !== rows.length)
    throw new Error('Invalid mutation body');
  return result.chunk.body;
}

export async function decodeSync(
  response: Response,
  queryCount?: number
): Promise<unknown> {
  const result = await run({
    kind: 'decode',
    bytes: await response.blob(),
    queryCount,
  });
  if (result.kind === 'invalid') throw new Error(result.message);
  if (result.kind !== 'decode') throw new Error('Invalid sync reply');
  return result.value;
}

export function syncLimitError(response: Response, maxBytes: unknown) {
  if (response.status === 413)
    return new SyncHttpPayloadTooLargeError(
      typeof maxBytes === 'number' ? maxBytes : null
    );
  assert.equals(response.status, 429, 'expected a sync rate limit');
  const retry = response.headers.get('Retry-After');
  return new SyncHttpRateLimitError(
    retry !== null && /^\d+$/.test(retry) ? Number(retry) * 1000 : 2000
  );
}
