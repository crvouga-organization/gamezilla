import { expect, test } from 'bun:test';
import {
  ALLOWED_LOAD_TEST_ORIGIN,
  aggregateActionSamples,
  assertTestApiOrigin,
  comparePredictedVsActual,
  formatReportMarkdown,
  type LichessAction,
  lichessWorkloadWeights,
  percentile,
  planLichessAction,
} from './m3-load-test';
import { buildLoadTestQuote } from './m3-load-test-quote';

test('origin guard accepts only https://m3-load-test.gamezilla.app', () => {
  expect(assertTestApiOrigin(ALLOWED_LOAD_TEST_ORIGIN).origin).toBe(
    ALLOWED_LOAD_TEST_ORIGIN
  );
  for (const rejected of [
    'https://demo-m3-load-test.acct.workers.dev',
    'https://api.gamezilla.app',
    'https://gamezilla.app',
    'http://m3-load-test.gamezilla.app',
    'https://m3-load-test.gamezilla.app:8443',
    'https://m3-load-test.gamezilla.app/api',
  ]) {
    expect(() => assertTestApiOrigin(rejected), rejected).toThrow();
  }
});

test('Lichess workload scheduler covers every action proportionally', () => {
  const weights = lichessWorkloadWeights();
  expect(weights.map((w) => w.action).sort()).toEqual([
    'appOpenAfterPlay',
    'appOpenCold',
    'appOpenUnchanged',
    'friendGame',
    'onlineMatch',
    'puzzleVisit',
  ]);
  const counts = new Map<LichessAction, number>();
  for (let i = 0; i < 1_000; i += 1) {
    const action = planLichessAction(i / 1_000, weights);
    counts.set(action, (counts.get(action) ?? 0) + 1);
  }
  expect(counts.get('onlineMatch') ?? 0).toBeGreaterThan(
    counts.get('friendGame') ?? 0
  );
  expect(counts.get('onlineMatch') ?? 0).toBeGreaterThan(
    counts.get('puzzleVisit') ?? 0
  );
  for (const item of weights)
    expect(counts.get(item.action) ?? 0).toBeGreaterThan(0);
});

test('aggregator accumulates HTTP, WS, bytes, errors, and latency percentiles', () => {
  const aggregated = aggregateActionSamples([
    {
      action: 'onlineMatch',
      ok: true,
      httpRequests: 11,
      wsConnections: 2,
      wsMessagesSent: 8,
      wsMessagesReceived: 6,
      bytesSent: 500,
      bytesReceived: 1_200,
      latencyMs: 120,
    },
    {
      action: 'onlineMatch',
      ok: false,
      httpRequests: 2,
      wsConnections: 0,
      bytesSent: 100,
      bytesReceived: 50,
      latencyMs: 400,
    },
  ]);
  expect(aggregated).toHaveLength(1);
  expect(aggregated[0]).toMatchObject({
    action: 'onlineMatch',
    count: 2,
    errors: 1,
    httpRequests: 13,
    wsConnections: 2,
    wsMessagesSent: 8,
    wsMessagesReceived: 6,
    bytesSent: 600,
    bytesReceived: 1_250,
  });
  expect(percentile([], 95)).toBe(0);
  expect(percentile([10, 20, 30, 40, 50], 95)).toBe(50);
});

test('predicted vs actual meter comparator computes deltas and renders markdown', () => {
  const quote = buildLoadTestQuote({
    players: 50,
    durationMinutes: 60,
    clusterSize: 'PS_20',
    budgetCapUsd: 35,
  });
  const cf = {
    workerRequests: 2_000,
    workerCpuMs: 50_000,
    objectRequests: 2_200,
    objectGbSeconds: 40,
    objectRowsRead: 2_000,
    objectRowsWritten: 1_000,
    r2ClassAOps: 25,
    r2ClassBOps: 100,
  };
  const db = {
    statementsTotal: 3_000,
    rowsReturnedTotal: 9_000,
    databaseBytes: 5_000_000,
  };
  const deltas = comparePredictedVsActual(quote, cf, db);
  expect(deltas.find((d) => d.meter === 'pgStatementsDelta')?.actual).toBe(
    3_000
  );
  const md = formatReportMarkdown({
    apiOrigin: ALLOWED_LOAD_TEST_ORIGIN,
    startedAt: '2027-01-01T00:00:00Z',
    endedAt: '2027-01-01T01:00:00Z',
    players: 50,
    durationMinutes: 60,
    quote,
    actions: aggregateActionSamples([]),
    cloudflare: cf,
    database: db,
    databaseBefore: null,
    deltas,
  });
  expect(md).toContain('Lichess-mix load-test report');
  expect(md).toContain('Predicted vs actual meter totals');
});
