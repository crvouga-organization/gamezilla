import { expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import { writeTelemetryDocument } from '@pkgs/observability-archive-shared-ts/telemetry-archive';
import {
  HOUR_MS,
  hourPrefix,
} from '@pkgs/observability-archive-shared-ts/telemetry-archive-keys';
import {
  ARCHIVE_LOOKBACK_MS,
  ArchiveTraceStore,
} from '@pkgs/observability-cli-shared-ts/archive-traces';
import {
  allOf,
  attributeIs,
  attributeMatches,
  attributeMissing,
  failed,
  named,
  slowerThan,
} from '@pkgs/observability-root-shared-ts/span-filter';
import type { TruncationNotice } from '@pkgs/observability-root-shared-ts/types';
import {
  archiveOf,
  type FixtureSpan,
  otlpDocumentOf,
  traceIdOf,
} from './trace-fixtures';

const ENV = 'prd';
const T0 = Date.UTC(2026, 11, 20, 10, 0, 0);
const NOW = T0 + 5 * HOUR_MS;
const MIN = 60_000;

const SPANS: readonly FixtureSpan[] = [
  {
    trace: 1,
    atMs: T0 + 10 * MIN,
    name: 'http.server.request',
    attributes: {
      'user.id': 'alice',
      'session.id': 's-1',
      'http.route': '/api/query',
      'http.response.status_code': 200,
    },
  },
  {
    trace: 2,
    atMs: T0 + HOUR_MS + 5 * MIN,
    name: 'outbox.drain',
    status: 'error',
    statusMessage: 'drain failed',
    attributes: { 'app.mutation.id': 'm-1', 'app.device.id': 'd-1' },
  },
  {
    trace: 3,
    atMs: T0 + 2 * HOUR_MS + 30 * MIN,
    name: 'http.server.request',
    durationMs: 900,
    attributes: {
      'http.route': '/api/mutations',
      'http.response.status_code': 200,
    },
    events: [
      { name: 'app.test.started', attributes: { 'app.test.id': 'test-1' } },
    ],
  },
  {
    trace: 4,
    atMs: T0 + 4 * HOUR_MS,
    name: 'db.query',
    attributes: { 'user.id': 'alice' },
  },
];

function listing(store: ObjectStore): {
  readonly store: ObjectStore;
  readonly prefixes: string[];
  readonly reads: string[];
} {
  const prefixes: string[] = [];
  const reads: string[] = [];
  return {
    prefixes,
    reads,
    store: {
      get: (key) => {
        reads.push(key);
        return store.get(key);
      },
      put: (key, bytes, type) => store.put(key, bytes, type),
      head: (key) => store.head(key),
      delete: (key) => store.delete(key),
      deleteMany: (keys) => store.deleteMany(keys),
      getUri: (key) => store.getUri(key),
      listKeys: (prefix) => {
        prefixes.push(prefix ?? '');
        return store.listKeys(prefix);
      },
      withPrefix: (prefix) => store.withPrefix(prefix),
    },
  };
}

async function archive(spans: readonly FixtureSpan[] = SPANS) {
  const counted = listing(await archiveOf(spans, { environment: ENV }));
  const traces = new ArchiveTraceStore({
    store: counted.store,
    environment: ENV,
    now: () => NOW,
  });
  return { ...counted, traces };
}

const hourOf = (atMs: number) => hourPrefix(ENV, 'traces', atMs);

test('a window lists only its own UTC hours and the hour its spans may still arrive in', async () => {
  const { traces, prefixes } = await archive();
  const window = { startMs: T0 + HOUR_MS, endMs: T0 + HOUR_MS + 50 * MIN };
  const found = await traces.recent(window);
  expect(found.map((ref) => ref.traceId)).toEqual([traceIdOf(2)]);
  expect(prefixes).toEqual([hourOf(T0 + HOUR_MS), hourOf(T0 + 2 * HOUR_MS)]);
  expect(traces.hoursListed()).toEqual([T0 + HOUR_MS, T0 + 2 * HOUR_MS]);
});

test('an hour already read is not listed or read again', async () => {
  const { traces, prefixes, reads } = await archive();
  const window = { startMs: T0, endMs: T0 + 50 * MIN };
  await traces.recent(window);
  const firstReads = reads.length;
  await traces.findByUser('alice', window);
  expect(prefixes).toHaveLength(2);
  expect(reads).toHaveLength(firstReads);
});

test('a span exported in the next hour is still found in its own window', async () => {
  const store = await archiveOf(
    [{ trace: 9, atMs: T0 + 59 * MIN, name: 'late' }],
    { environment: ENV, exportLagMs: 5 * MIN }
  );
  const traces = new ArchiveTraceStore({
    store,
    environment: ENV,
    now: () => NOW,
  });
  const found = await traces.recent({ startMs: T0, endMs: T0 + 59 * MIN });
  expect(found.map((ref) => ref.rootName)).toEqual(['late']);
});

test('recent puts errors first and errorsOnly keeps only them', async () => {
  const { traces } = await archive();
  const all = { startMs: T0, endMs: NOW };
  expect((await traces.recent(all)).map((ref) => ref.traceId)).toEqual([
    traceIdOf(2),
    traceIdOf(4),
    traceIdOf(3),
    traceIdOf(1),
  ]);
  expect(
    (await traces.recent(all, { errorsOnly: true })).map((ref) => ref.traceId)
  ).toEqual([traceIdOf(2)]);
});

test('a busy hour still shows its error trace first and announces the cut', async () => {
  const quiet: FixtureSpan[] = Array.from({ length: 130 }, (_, index) => ({
    trace: index + 100,
    atMs: T0 + index * 20_000,
    name: 'worker.fetch',
  }));
  const { traces } = await archive([
    ...quiet,
    { trace: 999, atMs: T0 + 5 * MIN, name: 'outbox.drain', status: 'error' },
  ]);
  const notices: TruncationNotice[] = [];
  const found = await traces.recent(
    { startMs: T0, endMs: T0 + HOUR_MS - 1 },
    { onTruncated: (notice) => notices.push(notice) }
  );
  expect(found[0]?.traceId).toBe(traceIdOf(999));
  expect(found).toHaveLength(51);
  expect(notices).toEqual([{ search: 'recent', kept: 50, reason: 'limit' }]);
});

test('identifier searches honour their window', async () => {
  const { traces } = await archive();
  const early = { startMs: T0, endMs: T0 + HOUR_MS };
  expect(
    (await traces.findByUser('alice', early)).map((ref) => ref.traceId)
  ).toEqual([traceIdOf(1)]);
  expect(
    (await traces.findBySession('s-1', early)).map((ref) => ref.traceId)
  ).toEqual([traceIdOf(1)]);
  expect(await traces.findByDevice('d-1', early)).toEqual([]);
  expect(
    (
      await traces.findByDevice('d-1', {
        startMs: T0 + HOUR_MS,
        endMs: T0 + 2 * HOUR_MS,
      })
    ).map((ref) => ref.traceId)
  ).toEqual([traceIdOf(2)]);
});

test('windowless lookups read the default lookback and nothing older', async () => {
  const { traces, prefixes } = await archive();
  expect((await traces.findByMutation('m-1'))[0]?.errorCount).toBe(1);
  expect((await traces.findByTest('test-1'))[0]?.traceId).toBe(traceIdOf(3));
  expect((await traces.getTrace(traceIdOf(4)))?.spans).toHaveLength(1);
  expect(await traces.getTrace(traceIdOf(77))).toBeNull();
  expect(prefixes).toHaveLength(ARCHIVE_LOOKBACK_MS / HOUR_MS + 1);
  const late = new ArchiveTraceStore({
    store: (await archive()).store,
    environment: ENV,
    now: () => T0 + ARCHIVE_LOOKBACK_MS + 3 * HOUR_MS,
  });
  expect(await late.findByMutation('m-1')).toEqual([]);
});

test('find resolves a trace id, then a correlation identifier', async () => {
  const { traces } = await archive();
  const window = { startMs: T0, endMs: NOW };
  expect((await traces.find(traceIdOf(3), window))?.kind).toBe('trace');
  expect((await traces.find('s-1', window))?.kind).toBe('session');
  expect((await traces.find('alice', window))?.traces).toHaveLength(2);
  expect(await traces.find('nobody', window)).toBeNull();
});

test('adjacent finds the nearest activity on either side', async () => {
  const { traces } = await archive();
  const around = await traces.adjacent({
    startMs: T0 + 2 * HOUR_MS,
    endMs: T0 + 3 * HOUR_MS,
  });
  expect(around.before?.traceId).toBe(traceIdOf(2));
  expect(around.nearby?.traceId).toBe(traceIdOf(3));
  expect(around.after?.traceId).toBe(traceIdOf(4));
});

test('schema names what the lookback holds', async () => {
  const { traces } = await archive();
  const schema = await traces.schema();
  expect(schema.spanNames).toEqual([
    'db.query',
    'http.server.request',
    'outbox.drain',
  ]);
  expect(schema.eventNames).toEqual(['app.test.started']);
  expect(schema.attributeNames).toContain('http.route');
});

test('span filters express status, name, duration and attribute questions', async () => {
  const { traces } = await archive();
  const all = { startMs: T0, endMs: NOW };
  const ids = async (filter: Parameters<typeof traces.findWhere>[1]) =>
    (await traces.findWhere(all, filter)).map((ref) => ref.traceId);
  expect(await ids(allOf(named('outbox.drain'), failed))).toEqual([
    traceIdOf(2),
  ]);
  expect(
    await ids(allOf(named('http.server.request'), slowerThan(500)))
  ).toEqual([traceIdOf(3)]);
  expect(
    await ids(
      allOf(
        attributeMatches('http.route', /^\/api\/(query|mutations)$/),
        attributeIs('http.response.status_code', 200),
        attributeMissing('user.id')
      )
    )
  ).toEqual([traceIdOf(3)]);
});

// regression: obs-environment-shares-all-tempo-traces
test('another environment in the same bucket is never read', async () => {
  const store = await archiveOf(SPANS, { environment: ENV });
  await archiveOf([{ trace: 50, atMs: T0 + 10 * MIN, name: 'dev.only' }], {
    environment: 'dev',
    store,
  });
  const counted = listing(store);
  const traces = new ArchiveTraceStore({
    store: counted.store,
    environment: ENV,
    now: () => NOW,
  });
  expect(await traces.getTrace(traceIdOf(50))).toBeNull();
  expect(
    counted.prefixes.every((prefix) => prefix.startsWith(`telemetry/${ENV}/`))
  ).toBe(true);
});

// regression: obs-tempo-search-truncates-silently
test('a window holding more export files than the budget keeps the newest and says so', async () => {
  const store = await archiveOf(SPANS, { environment: ENV });
  const traces = new ArchiveTraceStore({
    store,
    environment: ENV,
    now: () => NOW,
    maxObjects: 2,
  });
  const notices: TruncationNotice[] = [];
  const found = await traces.recent(
    { startMs: T0, endMs: NOW },
    { onTruncated: (notice) => notices.push(notice) }
  );
  expect(found.map((ref) => ref.traceId)).toEqual([traceIdOf(4), traceIdOf(3)]);
  expect(notices.map((notice) => notice.reason)).toContain('range');
});

test('one document may carry many spans and unreadable documents are skipped', async () => {
  const store = new ObjectStoreImplInMemory();
  const body = (value: unknown) =>
    new TextEncoder().encode(JSON.stringify(value));
  await writeTelemetryDocument(store, {
    environment: ENV,
    signal: 'traces',
    atMs: T0 + MIN,
    id: 'batch',
    body: body(
      otlpDocumentOf(
        [
          { trace: 7, atMs: T0, name: 'root' },
          {
            trace: 7,
            atMs: T0 + 1,
            name: 'child',
            parent: '0000000000000001',
          },
        ],
        { 'service.name': 'api' }
      )
    ),
  });
  await writeTelemetryDocument(store, {
    environment: ENV,
    signal: 'traces',
    atMs: T0 + 2 * MIN,
    id: 'broken',
    body: new TextEncoder().encode('{not json'),
  });
  const traces = new ArchiveTraceStore({
    store,
    environment: ENV,
    now: () => NOW,
  });
  const trace = await traces.getTrace(traceIdOf(7));
  expect(trace?.spans.map((span) => span.name)).toEqual(['root', 'child']);
  expect(trace?.spans[0]?.attributes['service.name']).toBe('api');
});

test('a lookback beyond the retention is refused', () => {
  expect(
    () =>
      new ArchiveTraceStore({
        store: new ObjectStoreImplInMemory(),
        environment: ENV,
        now: () => NOW,
        lookbackMs: 15 * 24 * HOUR_MS,
      })
  ).toThrow('14 day retention');
});
