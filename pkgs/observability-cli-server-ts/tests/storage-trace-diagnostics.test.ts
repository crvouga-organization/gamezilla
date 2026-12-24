import { expect, test } from 'bun:test';
import { collectProductionDiagnostics } from '../src/production-diagnostics-io';
import {
  failureKindOf,
  recentStorageTraceIds,
  storageQueries,
} from '../src/storage-trace-diagnostics';
import { archiveTraces, attribute, otlpSpan } from './archive-fixture';

const end = '2026-12-22T02:00:00Z';
const now = Date.parse(end);
const slowBase = now - 60_000;
const errorBase = now - 30_000;
const slowId = '11'.repeat(16);
const errorId = '22'.repeat(16);

function span(args: Parameters<typeof otlpSpan>[0]) {
  const base = args.traceId === slowId ? slowBase - 1_000 : errorBase - 2_000;
  return otlpSpan({
    ...args,
    startMs: base + args.startMs,
    endMs: base + args.endMs,
  });
}

const slowSpans = [
  span({
    traceId: slowId,
    spanId: '01',
    name: 'worker.fetch',
    startMs: 1_000,
    endMs: 1_240,
  }),
  span({
    traceId: slowId,
    spanId: '02',
    parentSpanId: '01',
    name: 'http.server.request',
    startMs: 1_005,
    endMs: 1_235,
    attributes: [attribute('http.route', '/api/query')],
  }),
  span({
    traceId: slowId,
    spanId: '03',
    parentSpanId: '02',
    name: 'db.transaction',
    startMs: 1_020,
    endMs: 1_190,
  }),
  span({
    traceId: slowId,
    spanId: '04',
    parentSpanId: '03',
    name: 'db.query',
    startMs: 1_025,
    endMs: 1_110,
    attributes: [
      attribute('db.operation.name', 'WITH'),
      attribute(
        'db.query.text',
        "WITH _b0 AS MATERIALIZED (SELECT secret FROM spaces WHERE id = 'private-user'), _b1 AS MATERIALIZED (SELECT secret FROM space_users JOIN public.matches ON true) SELECT (SELECT jsonb_agg(_r) FROM _b0 AS _r) AS _r0"
      ),
      attribute('user.id', 'private-user'),
    ],
  }),
  span({
    traceId: slowId,
    spanId: '05',
    parentSpanId: '03',
    name: 'db.query',
    startMs: 1_030,
    endMs: 1_065,
    attributes: [
      attribute('db.operation.name', 'SELECT'),
      attribute('db.query.text', 'SELECT 1 FROM auth_devices'),
    ],
  }),
];

const errorSpans = [
  span({
    traceId: errorId,
    spanId: '11',
    name: 'worker.fetch',
    startMs: 2_000,
    endMs: 2_040,
    attributes: [attribute('http.route', '/api/mutations')],
  }),
  span({
    traceId: errorId,
    spanId: '12',
    parentSpanId: '11',
    name: 'db.query',
    startMs: 2_010,
    endMs: 2_030,
    error: true,
    statusMessage:
      'could not serialize access due to concurrent update: private-secret row',
    attributes: [
      attribute('db.operation.name', 'UPDATE'),
      attribute(
        'db.query.text',
        "UPDATE outbox_events SET payload = 'private-secret' WHERE id = $1"
      ),
    ],
  }),
];

async function slowStorageReport() {
  const result = await collectProductionDiagnostics({
    env: { DIAGNOSTICS_WINDOW_END: end },
    traces: await archiveTraces([...slowSpans, ...errorSpans], now),
    now,
    signal: new AbortController().signal,
    fetch: async () => new Response('', { status: 500 }),
  });
  const section = result.text.split('## Slow-storage trace samples')[1] ?? '';
  const report: unknown = JSON.parse(
    section.split('```json')[1]?.split('```')[0] ?? ''
  );
  return { text: result.text, report };
}

const expectedSlowTrace = {
  source: 'slow',
  id: slowId,
  root: 'worker.fetch',
  route: '/api/query',
  durationMs: 240,
  dbQueryCount: 2,
  slowStatementsCapped: false,
  slowStatements: [
    {
      offsetMs: 25,
      durationMs: 85,
      operation: 'WITH',
      table: 'spaces',
      tables: ['spaces', 'space_users', 'matches'],
      cteCount: 2,
      overlappingQueries: 1,
      inTransaction: true,
    },
  ],
  capped: false,
  spans: [
    { name: 'worker.fetch', offsetMs: 0, durationMs: 240 },
    {
      name: 'http.server.request',
      offsetMs: 5,
      durationMs: 230,
      route: '/api/query',
    },
    { name: 'db.transaction', offsetMs: 20, durationMs: 170 },
    { name: 'db.query', offsetMs: 25, durationMs: 85, table: 'spaces' },
    {
      name: 'db.query',
      offsetMs: 30,
      durationMs: 35,
      table: 'auth_devices',
    },
  ],
};

const expectedErrorTrace = {
  source: 'error',
  id: errorId,
  root: 'worker.fetch',
  route: '/api/mutations',
  durationMs: 40,
  dbQueryCount: 1,
  slowStatementsCapped: false,
  slowStatements: [
    {
      offsetMs: 10,
      durationMs: 20,
      failed: true,
      failure: 'serialization',
      operation: 'UPDATE',
      table: 'outbox_events',
      overlappingQueries: 0,
    },
  ],
  capped: false,
  spans: [
    {
      name: 'worker.fetch',
      offsetMs: 0,
      durationMs: 40,
      route: '/api/mutations',
    },
    {
      name: 'db.query',
      offsetMs: 10,
      durationMs: 20,
      failed: true,
      table: 'outbox_events',
    },
  ],
};

// regression: slow-storage-had-no-statement-breakdown
test('slow and failed storage statements are sampled with route, tables, overlap and nothing private', async () => {
  const { text, report } = await slowStorageReport();
  expect(report).toHaveProperty('traces', [
    expectedSlowTrace,
    expectedErrorTrace,
  ]);
  expect(text).not.toMatch(/private|secret/);
  expect(report).toHaveProperty('windows.0', {
    source: 'slow',
    seconds: 1800,
    capped: false,
    traces: [
      {
        id: slowId,
        startTimeUnixNano: `${String(slowBase)}000000`,
        durationMs: 240,
      },
    ],
  });
  expect(
    storageQueries(now / 1000).map((query) => [query.source, query.seconds])
  ).toEqual([
    ['slow', 1800],
    ['slow', 3600],
    ['slow', 86_400],
    ['error', 1800],
    ['error', 3600],
    ['error', 86_400],
  ]);
});

const burstWindows = [
  {
    seconds: 86_400,
    traces: [
      {
        id: 'aa'.repeat(16),
        startTimeUnixNano: '1797800000000000000',
        durationMs: 30_075,
      },
      {
        id: 'bb'.repeat(16),
        startTimeUnixNano: '1797850000000000000',
        durationMs: 120,
      },
    ],
  },
  {
    seconds: 1800,
    traces: [
      {
        id: 'cc'.repeat(16),
        startTimeUnixNano: '1797900000000000000',
        durationMs: 30_075,
      },
      {
        id: 'dd'.repeat(16),
        startTimeUnixNano: '1797900005000000000',
        durationMs: 90,
      },
      {
        id: 'ee'.repeat(16),
        startTimeUnixNano: '1797900010000000000',
        durationMs: 110,
      },
    ],
  },
  {
    seconds: 3600,
    traces: [
      {
        id: 'dd'.repeat(16),
        startTimeUnixNano: '1797900005000000000',
        durationMs: 90,
      },
      {
        id: 'ff'.repeat(16),
        startTimeUnixNano: '1797899000000000000',
        durationMs: 150,
      },
      {
        id: '01'.repeat(16),
        startTimeUnixNano: '1797898000000000000',
        durationMs: 200,
      },
    ],
  },
];

test('recent burst traces are prioritized ahead of older day-window or long-running traces', () => {
  expect(recentStorageTraceIds(burstWindows)).toEqual([
    'ee'.repeat(16),
    'dd'.repeat(16),
    'cc'.repeat(16),
    'ff'.repeat(16),
    '01'.repeat(16),
  ]);
});

// regression: failed-storage-statements-had-no-reason
test('a failed storage statement is attributed to a fixed failure kind, never its message', () => {
  expect(
    [
      'could not serialize access due to read/write dependencies',
      'deadlock detected',
      'current transaction is aborted, commands ignored until end of transaction block',
      'duplicate key value violates unique constraint "x"',
      'canceling statement due to statement timeout',
      'Connection terminated unexpectedly',
      'something private',
    ].map(failureKindOf)
  ).toEqual([
    'serialization',
    'deadlock',
    'aborted-transaction',
    'unique-violation',
    'timeout',
    'connection',
    'other',
  ]);
  expect(failureKindOf(undefined)).toBeNull();
});
