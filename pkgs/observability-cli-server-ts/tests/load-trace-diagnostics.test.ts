import { expect, test } from 'bun:test';
import type { NarrateSpan } from '@pkgs/observability-root-shared-ts/narrate';
import { failed } from '@pkgs/observability-root-shared-ts/span-filter';
import { loadHangQueries } from '../src/load-trace-diagnostics';
import { collectProductionDiagnostics } from '../src/production-diagnostics-io';
import { archiveTraces, attribute, otlpSpan } from './archive-fixture';

const end = '2026-12-07T00:37:15Z';
const now = Date.parse(end);
const base = now - 60_000;
const deviceId = 'cd'.repeat(16);
const serverId = 'ef'.repeat(16);
const sessionId = 'ab'.repeat(16);

function requestSpans(traceId: string, rootName: string, route?: string) {
  return [
    otlpSpan({
      traceId,
      spanId: '02',
      parentSpanId: '01',
      name: 'db.query',
      startMs: base + 40,
      endMs: base + 900,
      attributes: [
        attribute(
          'db.query.text',
          "SELECT private FROM friends_blocks WHERE x = 'private'"
        ),
        attribute('user.id', 'private'),
      ],
    }),
    otlpSpan({
      traceId,
      spanId: '01',
      name: rootName,
      startMs: base,
      endMs: base + 1_100,
      attributes: route === undefined ? [] : [attribute('http.route', route)],
    }),
    otlpSpan({
      traceId,
      spanId: '03',
      parentSpanId: '01',
      name: 'db.query (private)',
      startMs: base + 950,
      endMs: base + 960,
    }),
  ];
}

const sessionSpans = [
  otlpSpan({
    traceId: sessionId,
    spanId: '11',
    name: 'GET',
    startMs: base,
    endMs: base + 300,
    attributes: [attribute('http.route', '/api/pubsub/socket')],
  }),
];

async function slowLoadReport() {
  const traces = await archiveTraces(
    [
      ...requestSpans(deviceId, 'sync.work.read'),
      ...requestSpans(serverId, 'POST', '/api/query'),
      ...sessionSpans,
    ],
    now
  );
  const result = await collectProductionDiagnostics({
    env: { DIAGNOSTICS_WINDOW_END: end },
    traces,
    now,
    signal: new AbortController().signal,
    fetch: async () => new Response('', { status: 500 }),
  });
  const section = result.text.split('## Slow-load trace samples')[1] ?? '';
  const report: unknown = JSON.parse(
    section.split('```json')[1]?.split('```')[0] ?? ''
  );
  return { text: result.text, report };
}

const queryBreakdown = [
  {
    name: 'db.query',
    offsetMs: 40,
    durationMs: 860,
    table: 'friends_blocks',
  },
  { name: 'other', offsetMs: 950, durationMs: 10 },
];

// regression: slow-loads-had-no-server-breakdown
test('slow loads and slow sign-in requests are reported with where their time went and nothing private', async () => {
  const { text, report } = await slowLoadReport();
  expect(report).toHaveProperty('traces', [
    {
      source: 'device',
      id: deviceId,
      capped: false,
      spans: [
        { name: 'sync.work.read', offsetMs: 0, durationMs: 1100 },
        ...queryBreakdown,
      ],
    },
    {
      source: 'server',
      id: serverId,
      capped: false,
      spans: [
        { name: 'POST', offsetMs: 0, durationMs: 1100, route: '/api/query' },
        ...queryBreakdown,
      ],
    },
    {
      source: 'session',
      id: sessionId,
      capped: false,
      spans: [
        {
          name: 'GET',
          offsetMs: 0,
          durationMs: 300,
          route: '/api/pubsub/socket',
        },
      ],
    },
  ]);
  expect(text).not.toMatch(/private/);
});

test('each slow-load question matches only its own kind of slow span', () => {
  const queries = loadHangQueries(now / 1000);
  const filterOf = (source: string) =>
    queries.find((query) => query.source === source)?.filter ?? failed;
  const sampleSpan = (
    name: string,
    durationMs: number,
    route?: string
  ): NarrateSpan => ({
    traceId: deviceId,
    spanId: '0000000000000001',
    name,
    startTimeMs: base,
    durationMs,
    status: 'ok',
    attributes: route === undefined ? {} : { 'http.route': route },
  });
  expect(filterOf('device')(sampleSpan('sync.work.read', 1_001))).toBe(true);
  expect(filterOf('device')(sampleSpan('sync.work.read', 999))).toBe(false);
  expect(filterOf('server')(sampleSpan('POST', 800, '/api/query'))).toBe(true);
  expect(filterOf('server')(sampleSpan('POST', 800, '/api/query/x'))).toBe(
    false
  );
  expect(filterOf('session')(sampleSpan('GET', 260, '/api/auth/token'))).toBe(
    true
  );
  expect(filterOf('session')(sampleSpan('GET', 260, '/v1/api/auth'))).toBe(
    false
  );
  expect(
    queries.map((query) => query.window.endMs - query.window.startMs)
  ).toEqual([
    3_600_000, 86_400_000, 3_600_000, 86_400_000, 3_600_000, 86_400_000,
  ]);
});
