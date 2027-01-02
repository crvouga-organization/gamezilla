import { expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import {
  createArchiveMetricSource,
  staticMetricSource,
} from '@platform/observability-archive-shared/metric-archive';
import {
  type CounterPoint,
  metricsDocumentOf,
} from '@platform/observability-archive-shared/otlp-metric-points';
import { writeTelemetryDocument } from '@platform/observability-archive-shared/telemetry-archive';
import { productionMetricSource } from '../src/production-source';
import { collectTransportAndRoomDiagnostics } from '../src/transport-room-diagnostics';

const END_ISO = '2027-01-02T00:00:00Z';
const END_MS = Date.parse(END_ISO);
const END_SEC = Math.floor(END_MS / 1_000);
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

function deltaPoint(
  name: string,
  attributes: Readonly<Record<string, string>>,
  atMs: number,
  value: number
): CounterPoint {
  return {
    kind: 'counter',
    name,
    attributes,
    temporality: 'delta',
    startMs: atMs - HOUR_MS,
    atMs,
    value,
  };
}

function cumulativeReadPoint(atMs: number, value: number): CounterPoint {
  return {
    kind: 'counter',
    name: 'sync.work.transport',
    attributes: { 'app.sync.stage': 'read', 'app.outcome': 'socket_ok' },
    temporality: 'cumulative',
    startMs: END_MS - DAY_MS - HOUR_MS,
    atMs,
    value,
  };
}

function sampleRoomPoints(atMs: number): readonly CounterPoint[] {
  const match = { 'app.room.module': 'chess-match' };
  return [
    deltaPoint('room.usage.storage_writes', match, atMs, 40),
    deltaPoint('room.usage.storage_reads', match, atMs, 100),
    deltaPoint('room.usage.connections_opened', match, atMs, 20),
    deltaPoint('room.usage.commands_handled', match, atMs, 400),
    deltaPoint('room.usage.awake_ms', match, atMs, 1_000),
    deltaPoint('room.usage.hibernation_restores', match, atMs, 8),
  ];
}

function sampleRecentPoints(atMs: number): readonly CounterPoint[] {
  return [
    cumulativeReadPoint(atMs, 180),
    deltaPoint(
      'sync.work.transport',
      { 'app.sync.stage': 'read', 'app.outcome': 'http' },
      atMs,
      20
    ),
    deltaPoint(
      'sync.work.transport',
      { 'app.sync.stage': 'write', 'app.outcome': 'socket_ok' },
      atMs,
      45
    ),
    deltaPoint(
      'sync.work.transport',
      { 'app.sync.stage': 'write', 'app.outcome': 'fallback' },
      atMs,
      5
    ),
    deltaPoint(
      'room.usage.awake_ms',
      { 'app.room.module': 'private/../secret' },
      atMs,
      50
    ),
  ];
}

async function putMetrics(
  store: ObjectStoreImplInMemory,
  id: string,
  atMs: number,
  points: readonly CounterPoint[]
) {
  await writeTelemetryDocument(store, {
    environment: 'prd',
    signal: 'metrics',
    atMs,
    id,
    body: new TextEncoder().encode(JSON.stringify(metricsDocumentOf(points))),
  });
}

async function seedSampleArchive() {
  const store = new ObjectStoreImplInMemory();
  const baselineMs = END_MS - DAY_MS - 600_000;
  const closedMs = END_MS - 3 * HOUR_MS;
  const recentMs = END_MS - HOUR_MS;
  await putMetrics(store, 'baseline', baselineMs, [
    cumulativeReadPoint(baselineMs, 100),
  ]);
  await putMetrics(store, 'closed-hour', closedMs, sampleRoomPoints(closedMs));
  await putMetrics(
    store,
    'recent-hour',
    recentMs,
    sampleRecentPoints(recentMs)
  );
  return store;
}

test('collectTransportAndRoomDiagnostics aggregates 24h cumulative and delta archive metrics read-only', async () => {
  const store = await seedSampleArchive();
  const beforeKeys = await store.listKeys('prd/');
  const source = productionMetricSource(
    { environment: 'prd', store, missing: [] },
    () => END_MS
  );
  const summary = await collectTransportAndRoomDiagnostics(source, END_SEC);
  expect(await store.listKeys('prd/')).toEqual(beforeKeys);
  expect(summary.endUtc).toBe('2027-01-02T00:00:00.000Z');
  expect(summary.windowHours).toBe(24);
  expect(summary.syncTransport).toEqual({
    read: {
      http: 20,
      fallback: 0,
      socketOk: 80,
      socketError: 0,
      total: 100,
      socketShare: 0.8,
    },
    write: {
      http: 0,
      fallback: 5,
      socketOk: 45,
      socketError: 0,
      total: 50,
      socketShare: 0.9,
    },
    total: {
      http: 20,
      fallback: 5,
      socketOk: 125,
      socketError: 0,
      total: 150,
      socketShare: 0.8333,
    },
  });
});

test('collectTransportAndRoomDiagnostics summarizes room usage ratios and sanitizes module names', async () => {
  const store = await seedSampleArchive();
  const source = productionMetricSource(
    { environment: 'prd', store, missing: [] },
    () => END_MS
  );
  const { roomUsage } = await collectTransportAndRoomDiagnostics(
    source,
    END_SEC
  );
  expect(roomUsage).toEqual({
    modulesCapped: false,
    total: {
      storageWrites: 40,
      storageReads: 100,
      connectionsOpened: 20,
      commandsHandled: 400,
      awakeMs: 1_050,
      hibernationRestores: 8,
      awakeMsPerCommand: 2.625,
      storageWritesPerConnection: 2,
      commandsPerConnection: 20,
      storageWritesPerCommand: 0.1,
    },
    modules: [
      {
        module: 'chess-match',
        storageWrites: 40,
        storageReads: 100,
        connectionsOpened: 20,
        commandsHandled: 400,
        awakeMs: 1_000,
        hibernationRestores: 8,
        awakeMsPerCommand: 2.5,
        storageWritesPerConnection: 2,
        commandsPerConnection: 20,
        storageWritesPerCommand: 0.1,
      },
      {
        module: 'unknown',
        storageWrites: 0,
        storageReads: 0,
        connectionsOpened: 0,
        commandsHandled: 0,
        awakeMs: 50,
        hibernationRestores: 0,
        awakeMsPerCommand: null,
        storageWritesPerConnection: null,
        commandsPerConnection: null,
        storageWritesPerCommand: null,
      },
    ],
  });
});

test('collectTransportAndRoomDiagnostics returns null ratios when empty', async () => {
  const summary = await collectTransportAndRoomDiagnostics(
    staticMetricSource([]),
    END_SEC
  );
  expect(summary.syncTransport.total.socketShare).toBeNull();
  expect(summary.roomUsage.modules).toEqual([]);
  expect(summary.roomUsage.total.awakeMsPerCommand).toBeNull();
  const archive = createArchiveMetricSource({
    store: new ObjectStoreImplInMemory(),
    environment: 'prd',
    now: () => END_MS,
    compact: false,
  });
  expect(
    (await collectTransportAndRoomDiagnostics(archive, END_SEC)).syncTransport
      .total.total
  ).toBe(0);
});

function sampleBreakdownPoints(
  olderAt: number,
  recentAt: number
): readonly CounterPoint[] {
  return [
    deltaPoint(
      'sync.work.transport',
      { 'app.sync.stage': 'read', 'app.outcome': 'http' },
      olderAt,
      10
    ),
    deltaPoint(
      'sync.work.transport',
      { 'app.sync.stage': 'read', 'app.outcome': 'http' },
      recentAt,
      6
    ),
    deltaPoint(
      'sync.work.transport',
      { 'app.sync.stage': 'read', 'app.outcome': 'socket_ok' },
      recentAt,
      14
    ),
    deltaPoint(
      'sync.transport.cause',
      {
        'app.sync.stage': 'read',
        'app.sync.cause': 'http_cold_start',
        'app.sync.session': 'automated_under_60s',
      },
      recentAt,
      4
    ),
    deltaPoint(
      'sync.transport.cause',
      {
        'app.sync.stage': 'read',
        'app.sync.cause': 'socket_ok',
        'app.sync.session': 'interactive_over_60s',
      },
      recentAt,
      14
    ),
    deltaPoint(
      'sync.work.target',
      {
        'app.sync.target': 'read-fast',
        'app.sync.cohort': 'synthetic',
        'app.outcome': 'good',
      },
      recentAt,
      12
    ),
    deltaPoint(
      'sync.work.target',
      {
        'app.sync.target': 'read-fast',
        'app.sync.cohort': 'foreground',
        'app.outcome': 'good',
      },
      recentAt,
      8
    ),
  ];
}

test('collectTransportAndRoomDiagnostics splits lastHour vs 24h causes, session duration rollups, old-bundle delta, and cohort shares', async () => {
  const source = staticMetricSource(
    sampleBreakdownPoints(END_MS - 3 * HOUR_MS, END_MS - 600_000)
  );
  const summary = await collectTransportAndRoomDiagnostics(source, END_SEC);
  expect(summary.syncTransport.total.total).toBe(30);
  expect(summary.lastHour.windowHours).toBe(1);
  expect(summary.lastHour.syncTransport.total).toEqual({
    http: 6,
    fallback: 0,
    socketOk: 14,
    socketError: 0,
    total: 20,
    socketShare: 0.7,
  });
  expect(summary.lastHour.syncTransportCauses.byCause).toEqual({
    http_cold_start: { read: 4, write: 0, total: 4 },
    socket_ok: { read: 14, write: 0, total: 14 },
  });
  expect(summary.lastHour.syncTransportCauses.rollups.over60s).toEqual({
    http: 0,
    fallback: 0,
    socketOk: 14,
    socketError: 0,
    total: 14,
    socketShare: 1,
  });
  expect(summary.lastHour.syncTransportCauses.oldBundleUnattributed).toEqual({
    http: 2,
    fallback: 0,
    socketOk: 0,
    socketError: 0,
    total: 2,
    socketShare: 0,
  });
  expect(summary.lastHour.syncWorkByCohort).toEqual({
    cohorts: { foreground: 8, synthetic: 12 },
    total: 20,
    syntheticShare: 0.6,
    interactiveShare: 0.4,
  });
});
