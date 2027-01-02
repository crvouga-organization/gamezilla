import { assert } from '@platform/assert-shared/singleton';
import { COST_ASSUMPTIONS } from '@product/infra-cost-shared/infra-cost-assumptions';
import type { LoadTestQuote } from './m3-load-test-quote';

export const ALLOWED_LOAD_TEST_ORIGIN = 'https://m3-load-test.gamezilla.app';

export type LichessAction =
  | 'onlineMatch'
  | 'friendGame'
  | 'puzzleVisit'
  | 'appOpenCold'
  | 'appOpenAfterPlay'
  | 'appOpenUnchanged';

export type ActionMeasurement = {
  readonly action: LichessAction;
  readonly count: number;
  readonly errors: number;
  readonly httpRequests: number;
  readonly wsConnections: number;
  readonly wsMessagesSent: number;
  readonly wsMessagesReceived: number;
  readonly bytesSent: number;
  readonly bytesReceived: number;
  readonly latenciesMs: readonly number[];
};

export type ActionSample = {
  readonly action: LichessAction;
  readonly ok: boolean;
  readonly httpRequests: number;
  readonly wsConnections?: number;
  readonly wsMessagesSent?: number;
  readonly wsMessagesReceived?: number;
  readonly bytesSent: number;
  readonly bytesReceived: number;
  readonly latencyMs: number;
};

export type WindowCloudflareMeters = {
  readonly workerRequests: number;
  readonly workerCpuMs: number;
  readonly objectRequests: number;
  readonly objectGbSeconds: number;
  readonly objectRowsRead: number;
  readonly objectRowsWritten: number;
  readonly r2ClassAOps: number;
  readonly r2ClassBOps: number;
};

export type DatabaseMeters = {
  readonly statementsTotal: number;
  readonly rowsReturnedTotal: number;
  readonly databaseBytes: number;
};

export type MeterDelta = {
  readonly meter: string;
  readonly predicted: number;
  readonly actual: number;
  readonly deltaPct: number | null;
};

export type LoadTestReport = {
  readonly apiOrigin: string;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly players: number;
  readonly durationMinutes: number;
  readonly quote: LoadTestQuote;
  readonly actions: readonly ActionMeasurement[];
  readonly cloudflare: WindowCloudflareMeters | null;
  readonly database: DatabaseMeters | null;
  readonly databaseBefore: DatabaseMeters | null;
  readonly deltas: readonly MeterDelta[];
};

export type WorkloadWeight = {
  readonly action: LichessAction;
  readonly weight: number;
};

export function lichessWorkloadWeights(): readonly WorkloadWeight[] {
  const puzzleVisits = COST_ASSUMPTIONS.puzzles.expected / 5;
  const opens = COST_ASSUMPTIONS.opens.expected;
  const afterPlay = Math.min(opens, COST_ASSUMPTIONS.onlineMatches.expected);
  const cold = COST_ASSUMPTIONS.firstVisits.expected;
  const unchanged = Math.max(1, opens - afterPlay * 0.5 - cold);
  return [
    { action: 'onlineMatch', weight: COST_ASSUMPTIONS.onlineMatches.expected },
    { action: 'friendGame', weight: COST_ASSUMPTIONS.friendGames.expected },
    { action: 'puzzleVisit', weight: puzzleVisits },
    { action: 'appOpenCold', weight: cold },
    { action: 'appOpenAfterPlay', weight: afterPlay * 0.5 },
    { action: 'appOpenUnchanged', weight: unchanged },
  ];
}

export function planLichessAction(
  roll: number,
  weights: readonly WorkloadWeight[] = lichessWorkloadWeights()
): LichessAction {
  const clamped = Math.min(0.999999, Math.max(0, roll));
  const total = weights.reduce((sum, item) => sum + item.weight, 0);
  let cursor = clamped * total;
  for (const item of weights) {
    cursor -= item.weight;
    if (cursor < 0) return item.action;
  }
  return weights[weights.length - 1]?.action ?? 'appOpenUnchanged';
}

export function assertTestApiOrigin(origin: string): URL {
  const url = new URL(origin);
  assert.ok(url.protocol === 'https:', 'load test target must use https://');
  assert.ok(
    !url.hostname.endsWith('.workers.dev'),
    'load test refuses *.workers.dev; use the Tofu custom domain'
  );
  assert.ok(
    url.hostname === 'm3-load-test.gamezilla.app',
    `load test target must be ${ALLOWED_LOAD_TEST_ORIGIN}`
  );
  assert.ok(url.port === '', 'load test target must use default HTTPS port');
  assert.ok(
    url.pathname === '/' && url.search === '',
    'load test target must be an origin without path or query'
  );
  return url;
}

export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return Math.round((sorted[idx] ?? 0) * 100) / 100;
}

export function aggregateActionSamples(
  samples: readonly ActionSample[]
): readonly ActionMeasurement[] {
  const buckets = new Map<
    LichessAction,
    {
      count: number;
      errors: number;
      httpRequests: number;
      wsConnections: number;
      wsMessagesSent: number;
      wsMessagesReceived: number;
      bytesSent: number;
      bytesReceived: number;
      latenciesMs: number[];
    }
  >();
  for (const sample of samples) {
    const existing = buckets.get(sample.action) ?? {
      count: 0,
      errors: 0,
      httpRequests: 0,
      wsConnections: 0,
      wsMessagesSent: 0,
      wsMessagesReceived: 0,
      bytesSent: 0,
      bytesReceived: 0,
      latenciesMs: [],
    };
    existing.count += 1;
    if (!sample.ok) existing.errors += 1;
    existing.httpRequests += sample.httpRequests;
    existing.wsConnections += sample.wsConnections ?? 0;
    existing.wsMessagesSent += sample.wsMessagesSent ?? 0;
    existing.wsMessagesReceived += sample.wsMessagesReceived ?? 0;
    existing.bytesSent += sample.bytesSent;
    existing.bytesReceived += sample.bytesReceived;
    existing.latenciesMs.push(sample.latencyMs);
    buckets.set(sample.action, existing);
  }
  return [...buckets.entries()].map(([action, data]) => ({ action, ...data }));
}

function deltaPct(predicted: number, actual: number): number | null {
  if (predicted === 0) return actual === 0 ? 0 : null;
  return Math.round(((actual - predicted) / predicted) * 10_000) / 100;
}

export function comparePredictedVsActual(
  quote: LoadTestQuote,
  cloudflare: WindowCloudflareMeters | null,
  databaseDelta: DatabaseMeters | null
): readonly MeterDelta[] {
  const predicted = (id: string) =>
    quote.lines.find((line) => line.id === id)?.expectedUnits ?? 0;
  const rows: MeterDelta[] = [];
  if (cloudflare !== null) {
    for (const [id, actual] of [
      ['workerRequests', cloudflare.workerRequests],
      ['workerCpuMs', cloudflare.workerCpuMs],
      ['objectRequests', cloudflare.objectRequests],
      ['objectGbSeconds', cloudflare.objectGbSeconds],
      ['objectRowsRead', cloudflare.objectRowsRead],
      ['objectRowsWritten', cloudflare.objectRowsWritten],
      ['fileWrites', cloudflare.r2ClassAOps],
      ['fileReads', cloudflare.r2ClassBOps],
    ] as const) {
      const expected = predicted(id);
      rows.push({
        meter: id,
        predicted: expected,
        actual,
        deltaPct: deltaPct(expected, actual),
      });
    }
  }
  if (databaseDelta !== null) {
    const expectedDbBytes = Math.round(
      predicted('databaseStoredGb') * 1_000_000_000
    );
    rows.push({
      meter: 'pgStatementsDelta',
      predicted: 0,
      actual: databaseDelta.statementsTotal,
      deltaPct: null,
    });
    rows.push({
      meter: 'pgDatabaseBytesDelta',
      predicted: expectedDbBytes,
      actual: databaseDelta.databaseBytes,
      deltaPct: deltaPct(expectedDbBytes, databaseDelta.databaseBytes),
    });
  }
  return rows;
}

export function formatReportMarkdown(report: LoadTestReport): string {
  const lines = [
    '### M3 Option (b) Lichess-mix load-test report',
    '',
    `- Origin: \`${report.apiOrigin}\``,
    `- Window: \`${report.startedAt}\` to \`${report.endedAt}\``,
    `- Players: ${String(report.players)}, duration: ${String(report.durationMinutes)} min`,
    `- Predicted incremental cost: $${report.quote.expectedTotalUsd.toFixed(4)} (worst-case cap $${report.quote.worstCaseTotalUsd.toFixed(4)})`,
    '',
    '| Action | Count | Errors | HTTP | WS conn | WS tx/rx | Sent (B) | Recv (B) | p50 (ms) | p95 (ms) | p99 (ms) |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...report.actions.map(
      (a) =>
        `| ${a.action} | ${String(a.count)} | ${String(a.errors)} | ${String(a.httpRequests)} | ${String(a.wsConnections)} | ${String(a.wsMessagesSent)}/${String(a.wsMessagesReceived)} | ${String(a.bytesSent)} | ${String(a.bytesReceived)} | ${String(percentile(a.latenciesMs, 50))} | ${String(percentile(a.latenciesMs, 95))} | ${String(percentile(a.latenciesMs, 99))} |`
    ),
    '',
  ];
  if (report.deltas.length > 0) {
    lines.push(
      '#### Predicted vs actual meter totals',
      '',
      '| Meter | Predicted | Actual | Delta % |',
      '| --- | ---: | ---: | ---: |',
      ...report.deltas.map(
        (d) =>
          `| ${d.meter} | ${String(d.predicted)} | ${String(d.actual)} | ${d.deltaPct === null ? 'n/a' : `${String(d.deltaPct)}%`} |`
      ),
      ''
    );
  }
  return lines.join('\n');
}
