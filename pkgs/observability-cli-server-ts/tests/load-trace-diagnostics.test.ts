import { expect, test } from 'bun:test';
import { loadHangQueries } from '../src/load-trace-diagnostics';
import { collectProductionDiagnostics } from '../src/production-diagnostics-io';

const end = '2026-12-07T00:37:15Z';
const now = Date.parse(end);
const id = 'cd'.repeat(16);
const serverId = 'ef'.repeat(16);
const sessionId = 'ab'.repeat(16);

function attribute(key: string, value: string) {
  return { key, value: { stringValue: value } };
}

function span(args: {
  readonly spanId: string;
  readonly name: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly attributes?: ReturnType<typeof attribute>[];
}) {
  return {
    traceId: id,
    spanId: args.spanId,
    name: args.name,
    startTimeUnixNano: String(args.startMs * 1_000_000),
    endTimeUnixNano: String(args.endMs * 1_000_000),
    attributes: args.attributes ?? [],
  };
}

const spans = [
  span({
    spanId: '02',
    name: 'db.query',
    startMs: 1_040,
    endMs: 1_900,
    attributes: [
      attribute(
        'db.query.text',
        "SELECT private FROM friends_blocks WHERE x = 'private'"
      ),
      attribute('user.id', 'private'),
    ],
  }),
  span({
    spanId: '01',
    name: 'POST',
    startMs: 1_000,
    endMs: 2_100,
    attributes: [attribute('http.route', '/api/query')],
  }),
  span({
    spanId: '03',
    name: 'db.query (private)',
    startMs: 1_950,
    endMs: 1_960,
  }),
];

function answerTempo(url: URL): Response {
  if (url.pathname.startsWith('/tempo/api/traces/')) {
    return Response.json({ batches: [{ scopeSpans: [{ spans }] }] });
  }
  const query = url.searchParams.get('q') ?? '';
  const hit = query.includes('sync.work.read')
    ? id
    : query.includes('pubsub')
      ? sessionId
      : query.includes('http.route')
        ? serverId
        : null;
  return Response.json({
    traces: hit === null ? [] : [{ traceID: hit, durationMs: 1_100 }],
  });
}

async function slowLoadReport() {
  const result = await collectProductionDiagnostics({
    env: {
      DIAGNOSTICS_WINDOW_END: end,
      OBS_TEMPO_URL: 'https://tempo.example/tempo',
      OBS_TEMPO_TOKEN: 'tempo-token-value',
    },
    now,
    signal: new AbortController().signal,
    fetch: (input) =>
      new Promise((resolve) => {
        resolve(answerTempo(new URL(input)));
      }),
  });
  const section = result.text.split('## Slow-load Tempo samples')[1] ?? '';
  const report: unknown = JSON.parse(
    section.split('```json')[1]?.split('```')[0] ?? ''
  );
  return { text: result.text, report };
}

// regression: slow-loads-had-no-server-breakdown
test('slow loads and slow sign-in requests are reported with where their time went and nothing private', async () => {
  const { text, report } = await slowLoadReport();
  const summary = {
    capped: false,
    spans: [
      { name: 'POST', offsetMs: 0, durationMs: 1100, route: '/api/query' },
      {
        name: 'db.query',
        offsetMs: 40,
        durationMs: 860,
        table: 'friends_blocks',
      },
      { name: 'other', offsetMs: 950, durationMs: 10 },
    ],
  };
  expect(report).toHaveProperty('traces', [
    { source: 'device', id, ...summary },
    { source: 'server', id: serverId, ...summary },
    { source: 'session', id: sessionId, ...summary },
  ]);
  expect(text).not.toMatch(/private|token-value/);
  for (const query of loadHangQueries(now / 1000)) {
    expect(query.params.get('q')).toContain('"prd"');
    expect(query.params.get('q')).toContain('span:duration > ');
  }
});
