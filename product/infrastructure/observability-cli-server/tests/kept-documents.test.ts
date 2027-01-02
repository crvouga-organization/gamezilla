import { expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { writeTelemetryDocument } from '@platform/observability-archive-shared/telemetry-archive';
import { rollupKey } from '@platform/observability-archive-shared/telemetry-archive-keys';
import { keepRawDocuments } from '@product/observability-cli-server/kept-documents';
import { productionTraceStore } from '../src/production-source';

const NOW = Date.UTC(2027, 0, 2, 12, 30, 0);
const TRACE = '11'.repeat(16);

function span(traceId: string, atMs: number): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      traceId,
      spanId: '22'.repeat(8),
      name: 'worker.fetch',
      startTimeMs: atMs,
      durationMs: 3,
    })
  );
}

function countedReads() {
  const store = new ObjectStoreImplInMemory();
  const reads: string[] = [];
  const counted: ObjectStore = {
    get: (key) => {
      reads.push(key);
      return store.get(key);
    },
    put: (...args) => store.put(...args),
    head: (key) => store.head(key),
    delete: (key) => store.delete(key),
    deleteMany: (keys) => store.deleteMany(keys),
    getUri: (key) => store.getUri(key),
    listKeys: (prefix) => store.listKeys(prefix),
    withPrefix: (prefix) => store.withPrefix(prefix),
  };
  return { counted, reads };
}

const ask = (store: ObjectStore | null, traceId: string) =>
  productionTraceStore(
    { environment: 'prd', store, missing: [] },
    () => NOW
  ).getTrace(traceId);

test('later queries of a run read only the documents that arrived since, and answer the same', async () => {
  const kept = new ObjectStoreImplInMemory();
  const { counted, reads } = countedReads();
  const write = (id: string, traceId: string, atMs: number) =>
    writeTelemetryDocument(counted, {
      environment: 'prd',
      signal: 'traces',
      atMs,
      id,
      body: span(traceId, atMs),
    });
  await write('one', TRACE, NOW - 60_000);
  await write('two', '33'.repeat(16), NOW - 50_000);
  const direct = await ask(counted, TRACE);
  reads.length = 0;

  const first = await ask(keepRawDocuments(counted, kept), TRACE);
  expect(reads).toHaveLength(2);
  await write('three', '44'.repeat(16), NOW - 40_000);
  const second = await ask(keepRawDocuments(counted, kept), TRACE);

  expect(reads).toHaveLength(3);
  expect(first).toEqual(direct);
  expect(second).toEqual(direct);
});

test('an hourly summary, which can be rewritten, is never kept', async () => {
  const { counted, reads } = countedReads();
  const key = rollupKey('prd', NOW);
  await counted.put(key, new Uint8Array([1]), 'application/json');
  const store = keepRawDocuments(counted, new ObjectStoreImplInMemory());
  await store.get(key);
  await store.get(key);
  expect(reads).toEqual([key, key]);
});

test('a full disk costs a repeated read, never an answer', async () => {
  const { counted, reads } = countedReads();
  await writeTelemetryDocument(counted, {
    environment: 'prd',
    signal: 'traces',
    atMs: NOW - 60_000,
    id: 'one',
    body: span(TRACE, NOW - 60_000),
  });
  const full = new ObjectStoreImplInMemory();
  full.put = () => Promise.reject(new Error('disk full'));
  const store = keepRawDocuments(counted, full);
  expect((await ask(store, TRACE))?.spans).toHaveLength(1);
  expect((await ask(store, TRACE))?.spans).toHaveLength(1);
  expect(reads).toHaveLength(2);
});
