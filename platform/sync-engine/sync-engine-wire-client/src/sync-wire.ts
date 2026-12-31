import type { ActorDefinition } from '@platform/actor-shared/actor';
import {
  contractBatchKey,
  MAX_QUERY_BATCH,
  MAX_QUERY_BODY_BYTES,
  type MutationRequestItem,
  type QueryRequestItem,
} from '@platform/sync-engine-shared/v2';
import {
  extractResponses,
  packQueryBatch,
  validateWireQueryBatch,
} from './query-wire-response';
import { fitUploadBatch } from './valid-mutation-response';

type WireTask =
  | { kind: 'queries'; rows: readonly QueryRequestItem[] }
  | { kind: 'mutations'; rows: readonly MutationRequestItem[]; fit: boolean }
  | { kind: 'decode'; bytes: Blob; queryCount: number | undefined };

type Chunk = { count: number; body: string };
type WireResult =
  | { kind: 'queries'; chunks: Chunk[] }
  | { kind: 'mutations'; chunk: Chunk }
  | { kind: 'decode'; value: unknown }
  | { kind: 'invalid'; message: string };

const PACK_QUERY_BYTES = 16 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const emptyBytes = encoder.encode('{"queries":[]}').length;

function queryBodies(rows: readonly QueryRequestItem[]): Chunk[] {
  const chunks: Chunk[] = [];
  let end = 0;
  let items: string[] = [];
  let bytes = emptyBytes;
  function flush() {
    if (!items.length) return;
    const key = contractBatchKey(
      'queries',
      rows.slice(end - items.length, end)
    );
    chunks.push({
      count: items.length,
      body: '{"' + key + '":[' + items.join(',') + ']}',
    });
    items = [];
    bytes = emptyBytes;
  }
  for (const row of rows) {
    const item = JSON.stringify(row);
    const size = encoder.encode(item).length;
    if (
      items.length === MAX_QUERY_BATCH ||
      bytes + size + 1 > MAX_QUERY_BODY_BYTES
    )
      flush();
    bytes += size + (items.length ? 1 : 0);
    items.push(item);
    end += 1;
  }
  flush();
  return chunks;
}

export async function processWire(
  task: WireTask,
  remote = false
): Promise<WireResult> {
  if (task.kind === 'queries')
    return { kind: task.kind, chunks: queryBodies(task.rows) };
  if (task.kind === 'mutations') {
    const mutations = task.fit ? fitUploadBatch(task.rows) : task.rows;
    return {
      kind: task.kind,
      chunk: {
        count: mutations.length,
        body: JSON.stringify({
          [contractBatchKey('mutations', mutations)]: mutations,
        }),
      },
    };
  }
  try {
    const value: unknown = JSON.parse(
      decoder.decode(await task.bytes.arrayBuffer())
    );
    if (task.queryCount !== undefined) {
      const responses = validateWireQueryBatch(
        extractResponses(value),
        task.queryCount
      );
      if (remote && task.bytes.size >= PACK_QUERY_BYTES)
        return {
          kind: task.kind,
          value: { responses: packQueryBatch(responses, task.bytes) },
        };
    }
    return { kind: task.kind, value };
  } catch (error) {
    return {
      kind: 'invalid',
      message: error instanceof Error ? error.message : 'Invalid sync response',
    };
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isChunk(value: unknown): value is Chunk {
  if (!record(value)) return false;
  const { body, count } = value;
  return typeof body === 'string' && Number.isSafeInteger(count);
}

export const syncWire: ActorDefinition<WireTask, WireResult> = {
  name: 'sync-wire',
  input(value): value is WireTask {
    if (!record(value)) return false;
    const { kind, rows, fit } = value;
    if (!Array.isArray(rows)) return false;
    if (kind === 'queries')
      return rows.every(
        (row: unknown) =>
          record(row) &&
          typeof row['name'] === 'string' &&
          record(row['params'])
      );
    return (
      kind === 'mutations' &&
      typeof fit === 'boolean' &&
      rows.every(
        (row: unknown) =>
          record(row) &&
          typeof row['id'] === 'string' &&
          typeof row['args'] === 'string'
      )
    );
  },
  output(value): value is WireResult {
    if (!record(value)) return false;
    const { kind, chunks, chunk } = value;
    if (kind === 'queries')
      return Array.isArray(chunks) && chunks.every(isChunk);
    return kind === 'mutations' && isChunk(chunk);
  },
  create: () => (task) => processWire(task, true),
};
