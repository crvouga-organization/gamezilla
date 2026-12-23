import { expect, test } from 'bun:test';
import { collectProductionDiagnostics } from '../src/production-diagnostics-io';
import {
  recentStorageTraceIds,
  storageQueries,
} from '../src/storage-trace-diagnostics';

const end = '2026-12-22T02:00:00Z';
const now = Date.parse(end);
const slowId = '11'.repeat(16);
const errorId = '22'.repeat(16);

function attribute(key: string, value: string) {
  return { key, value: { stringValue: value } };
}

function span(args: {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly name: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly error?: boolean;
  readonly attributes?: ReturnType<typeof attribute>[];
}) {
  return {
    traceId: args.traceId,
    spanId: args.spanId,
    ...(args.parentSpanId === undefined
      ? {}
      : { parentSpanId: args.parentSpanId }),
    name: args.name,
    startTimeUnixNano: String(args.startMs * 1_000_000),
    endTimeUnixNano: String(args.endMs * 1_000_000),
    ...(args.error === true ? { status: { code: 2 } } : {}),
    attributes: args.attributes ?? [],
  };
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
    attributes: [
      attribute('db.operation.name', 'UPDATE'),
      attribute(
        'db.query.text',
        "UPDATE outbox_events SET payload = 'private-secret' WHERE id = $1"
      ),
    ],
  }),
];

function answerTempo(url: URL): Response {
  if (url.pathname === `/tempo/api/traces/${slowId}`) {
    return Response.json({ batches: [{ scopeSpans: [{ spans: slowSpans }] }] });
  }
  if (url.pathname === `/tempo/api/traces/${errorId}`) {
    return Response.json({
      batches: [{ scopeSpans: [{ spans: errorSpans }] }],
    });
  }
  const query = url.searchParams.get('q') ?? '';
  if (query.includes('span:name = "db.query" && span:duration > 50ms')) {
    return Response.json({
      traces: [
        {
          traceID: slowId,
          startTimeUnixNano: String(now * 1_000_000 - 60_000_000_000),
          durationMs: 240,
        },
      ],
    });
  }
  if (query.includes('span:name = "db.query" && span:status = error')) {
    return Response.json({
      traces: [
        {
          traceID: errorId,
          startTimeUnixNano: String(now * 1_000_000 - 30_000_000_000),
          durationMs: 40,
        },
      ],
    });
  }
  return Response.json({ traces: [] });
}

async function slowStorageReport() {
  const result = await collectProductionDiagnostics({
    env: {
      DIAGNOSTICS_WINDOW_END: end,
      OBS_TEMPO_URL: 'https://tempo.example/tempo',
      OBS_TEMPO_TOKEN: 'tempo-token-value',
    },
    now,
    signal: new AbortController().signal,
    fetch: async (input) => answerTempo(new URL(input)),
  });
  const section = result.text.split('## Slow-storage Tempo samples')[1] ?? '';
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
  expect(text).not.toMatch(/private|secret|token-value/);
  for (const query of storageQueries(now / 1000)) {
    expect(query.params.get('q')).toContain('"prd"');
    expect(query.params.get('q')).toContain('span:name = "db.query"');
    expect(query.params.get('limit')).toBe('20');
  }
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
