import {
  type ActorDefinition,
  type ActorRef,
  openRemoteActor,
} from '@platform/actor-shared/actor';
import { assert } from '@platform/assert-shared/singleton';
import type {
  BlobChunkUpload,
  BlobTransport,
  BlobUploadStatus,
} from '@platform/sync-engine-results-shared/blob-wire';
import { BLOB_HEADERS } from '@platform/sync-engine-results-shared/blob-wire';
import {
  MAX_QUERY_BATCH,
  type MutationRequestItem,
  type QueryRequestItem,
} from '@platform/sync-engine-shared/v2';
import { raceUntilAborted } from '@platform/sync-engine-snapshots-client/race-until-aborted';
import { syncDecode } from './sync-decode';
import { SyncHttpPayloadTooLargeError } from './sync-http-payload-too-large-error';
import { SyncHttpRateLimitError } from './sync-http-rate-limit-error';
import { SyncHttpServerError } from './sync-http-server-error';
import { processWire, syncWire } from './sync-wire';

type Task = Parameters<typeof processWire>[0];
type Result = Awaited<ReturnType<typeof processWire>>;
type DecodeTask = Extract<Task, { kind: 'decode' }>;
type DecodeResult = Extract<Result, { kind: 'decode' | 'invalid' }>;
type Slot<I, O> = {
  readonly def: Omit<ActorDefinition<I, O>, 'create'>;
  ref?: ActorRef<I, O>;
};
const planSlot: Slot<Task, Result> = { def: syncWire };
const decodeSlot: Slot<DecodeTask, DecodeResult> = { def: syncDecode };

function ensure<I, O>(slot: Slot<I, O>): ActorRef<I, O> | null {
  if (slot.ref) {
    try {
      slot.ref.subscribe(() => {})();
      return slot.ref;
    } catch {
      delete slot.ref;
    }
  }
  const actor = openRemoteActor(slot.def);
  if (actor) slot.ref = actor;
  return actor;
}

const readyByActor = new WeakMap<object, Promise<void>>();
const EMPTY_DECODE_PROBE = new Blob(['{"responses":[]}']);

function warmSlot<I extends Task, O extends Result>(
  slot: Slot<I, O>,
  probe: I
): Promise<void> {
  const actor = ensure(slot);
  if (!actor) return Promise.resolve();
  const cached = readyByActor.get(actor);
  if (cached !== undefined) return cached;
  const warming = actor.ask(probe).then(
    () => undefined,
    () => {
      readyByActor.delete(actor);
      if (slot.ref === actor && actor.pending() === 0) {
        actor.stop();
        delete slot.ref;
      }
    }
  );
  readyByActor.set(actor, warming);
  return warming;
}

export function warmSyncWire(): void {
  ensure(planSlot);
  ensure(decodeSlot);
}

export async function warmSyncWireReady(): Promise<void> {
  await Promise.all([
    warmSlot(planSlot, { kind: 'queries', rows: [] }),
    warmSlot(decodeSlot, {
      kind: 'decode',
      bytes: EMPTY_DECODE_PROBE,
      queryCount: 0,
    }),
  ]);
}

async function ask<I extends Task, O extends Result>(
  slot: Slot<I, O>,
  task: I,
  signal?: AbortSignal
): Promise<Result> {
  signal?.throwIfAborted();
  const actor = ensure(slot);
  if (actor) {
    try {
      return await actor.ask(task, signal ? { signal } : undefined);
    } catch {
      signal?.throwIfAborted();
      if (slot.ref === actor && actor.pending() === 0) {
        actor.stop();
        delete slot.ref;
      }
    }
  }
  return processWire(task);
}

function run(task: Task, signal?: AbortSignal): Promise<Result> {
  return task.kind === 'decode'
    ? ask(decodeSlot, task, signal)
    : ask(planSlot, task, signal);
}

const bodies = new WeakMap<readonly unknown[], string>();

export async function queryChunks(
  rows: readonly QueryRequestItem[],
  reuse = false
) {
  if (rows.length === 0) return [];
  assert.ok(rows.length <= MAX_QUERY_BATCH * 256, 'query sweep batch cap');
  if (reuse && bodies.has(rows)) {
    await warmSlot(decodeSlot, {
      kind: 'decode',
      bytes: EMPTY_DECODE_PROBE,
      queryCount: 0,
    });
    return [rows];
  }
  await warmSyncWireReady();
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
  ensure(decodeSlot);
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
  ensure(decodeSlot);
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

export async function throwForServerError(
  response: Response,
  path: string
): Promise<never> {
  const text = await response.text().catch(() => '');
  throw new SyncHttpServerError(path, response.status, text);
}

type BlobRequest = {
  readonly method: 'GET' | 'POST' | 'PUT';
  readonly path: string;
  readonly body?: string | Uint8Array;
  readonly headers?: Readonly<Record<string, string>>;
};

function isBlobUploadStatus(value: unknown): value is BlobUploadStatus {
  return (
    typeof value === 'object' &&
    value !== null &&
    'state' in value &&
    'received' in value &&
    (value.state === 'unknown' ||
      value.state === 'uploading' ||
      value.state === 'ready') &&
    Array.isArray(value.received) &&
    value.received.every((index) => typeof index === 'number')
  );
}

export function createBlobTransport(
  base: string,
  request: (request: BlobRequest) => Promise<unknown>
): BlobTransport {
  return {
    putChunk: async (chunk: BlobChunkUpload) => {
      await request({
        method: 'PUT',
        path: `${base}/${chunk.id}/chunks/${String(chunk.index)}`,
        body: chunk.bytes,
        headers: {
          'Content-Type': 'application/octet-stream',
          [BLOB_HEADERS.size]: String(chunk.declaration.size),
          [BLOB_HEADERS.contentType]: chunk.declaration.contentType,
          [BLOB_HEADERS.sha256]: chunk.declaration.sha256,
          [BLOB_HEADERS.chunkSha256]: chunk.sha256,
        },
      });
    },
    status: async (id) => {
      const status = await request({ method: 'GET', path: `${base}/${id}` });
      if (!isBlobUploadStatus(status))
        throw new Error(`${base}/${id} returned a malformed upload status`);
      return status;
    },
    complete: async (id) => {
      await request({ method: 'POST', path: `${base}/${id}/complete` });
    },
  };
}
