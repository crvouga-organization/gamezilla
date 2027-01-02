import { counterIncrease } from '@platform/observability-archive-shared/metric-query';
import type { TimeWindow } from '@platform/observability-archive-shared/metric-selector';
import type { MetricPoint } from '@platform/observability-archive-shared/otlp-metric-points';
import {
  SYNC_TARGET_METRIC,
  SYNC_TRANSPORT_CAUSE_METRIC,
  SYNC_TRANSPORT_METRIC,
  type SyncTransportCause,
  type SyncTransportSession,
} from '@platform/observability-shared/metric-contract';
import {
  SYNC_TRANSPORT_CAUSES,
  SYNC_TRANSPORT_SESSIONS,
} from '@platform/observability-shared/sync-transport-cause';

function transportCause(label: string | undefined): SyncTransportCause | null {
  return SYNC_TRANSPORT_CAUSES.find((cause) => cause === label) ?? null;
}

function transportSession(label: string | undefined): SyncTransportSession {
  return (
    SYNC_TRANSPORT_SESSIONS.find((session) => session === label) ?? 'unknown'
  );
}

export type TransportCounts = {
  http: number;
  fallback: number;
  socketOk: number;
  socketError: number;
};

export type TransportBucketSummary = {
  readonly http: number;
  readonly fallback: number;
  readonly socketOk: number;
  readonly socketError: number;
  readonly total: number;
  readonly socketShare: number | null;
};

type CauseCounts = { read: number; write: number };

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function ratio(numerator: number, denominator: number): number | null {
  return denominator > 0 ? round4(numerator / denominator) : null;
}

function emptyTransport(): TransportCounts {
  return { http: 0, fallback: 0, socketOk: 0, socketError: 0 };
}

function addOutcome(
  target: TransportCounts,
  outcome: string,
  value: number
): void {
  if (outcome === 'http') target.http += value;
  else if (outcome === 'fallback') target.fallback += value;
  else if (outcome === 'socket_ok') target.socketOk += value;
  else if (outcome === 'socket_error') target.socketError += value;
}

function addCauseOutcome(
  target: TransportCounts,
  cause: string,
  value: number
): void {
  if (cause === 'socket_ok') target.socketOk += value;
  else if (cause === 'socket_error') target.socketError += value;
  else if (cause.startsWith('fallback_')) target.fallback += value;
  else if (cause.startsWith('http_')) target.http += value;
}

function mergeTransport(
  a: TransportCounts | undefined,
  b: TransportCounts | undefined
): TransportCounts {
  return {
    http: (a?.http ?? 0) + (b?.http ?? 0),
    fallback: (a?.fallback ?? 0) + (b?.fallback ?? 0),
    socketOk: (a?.socketOk ?? 0) + (b?.socketOk ?? 0),
    socketError: (a?.socketError ?? 0) + (b?.socketError ?? 0),
  };
}

function finalizeTransport(counts: TransportCounts): TransportBucketSummary {
  const total =
    counts.http + counts.fallback + counts.socketOk + counts.socketError;
  return {
    http: Math.round(counts.http),
    fallback: Math.round(counts.fallback),
    socketOk: Math.round(counts.socketOk),
    socketError: Math.round(counts.socketError),
    total: Math.round(total),
    socketShare: ratio(counts.socketOk, total),
  };
}

export function summarizeSyncTransport(
  points: readonly MetricPoint[],
  window: TimeWindow
) {
  const read = emptyTransport();
  const write = emptyTransport();
  const total = emptyTransport();
  const rows = counterIncrease(
    points,
    { name: SYNC_TRANSPORT_METRIC.name, where: [] },
    window,
    ['app.sync.stage', 'app.outcome']
  );
  for (const { labels, value } of rows) {
    if (value <= 0) continue;
    const stage = labels['app.sync.stage'] ?? '';
    const outcome = labels['app.outcome'] ?? '';
    if (stage === 'read') addOutcome(read, outcome, value);
    else if (stage === 'write') addOutcome(write, outcome, value);
    else continue;
    addOutcome(total, outcome, value);
  }
  return {
    read: finalizeTransport(read),
    write: finalizeTransport(write),
    total: finalizeTransport(total),
  };
}

function unattributedDelta(
  all: TransportBucketSummary,
  attributed: TransportBucketSummary
): TransportBucketSummary {
  return finalizeTransport({
    http: Math.max(0, all.http - attributed.http),
    fallback: Math.max(0, all.fallback - attributed.fallback),
    socketOk: Math.max(0, all.socketOk - attributed.socketOk),
    socketError: Math.max(0, all.socketError - attributed.socketError),
  });
}

function sessionRollups(
  bySession: ReadonlyMap<SyncTransportSession, TransportCounts>
) {
  return {
    over60s: finalizeTransport(
      mergeTransport(
        bySession.get('interactive_over_60s'),
        bySession.get('automated_over_60s')
      )
    ),
    under60s: finalizeTransport(
      mergeTransport(
        bySession.get('interactive_under_60s'),
        bySession.get('automated_under_60s')
      )
    ),
    interactive: finalizeTransport(
      mergeTransport(
        bySession.get('interactive_under_60s'),
        bySession.get('interactive_over_60s')
      )
    ),
    automated: finalizeTransport(
      mergeTransport(
        bySession.get('automated_under_60s'),
        bySession.get('automated_over_60s')
      )
    ),
  };
}

export function summarizeSyncTransportCauses(
  points: readonly MetricPoint[],
  window: TimeWindow,
  overall: TransportBucketSummary
) {
  const byCause = new Map<SyncTransportCause, CauseCounts>();
  const bySession = new Map<SyncTransportSession, TransportCounts>();
  const total = emptyTransport();
  const rows = counterIncrease(
    points,
    { name: SYNC_TRANSPORT_CAUSE_METRIC.name, where: [] },
    window,
    ['app.sync.stage', 'app.sync.cause', 'app.sync.session']
  );
  for (const { labels, value } of rows) {
    if (value <= 0) continue;
    const stage = labels['app.sync.stage'] ?? '';
    const cause = transportCause(labels['app.sync.cause']);
    const session = transportSession(labels['app.sync.session']);
    if (cause === null || (stage !== 'read' && stage !== 'write')) continue;
    const causeEntry = byCause.get(cause) ?? { read: 0, write: 0 };
    causeEntry[stage] += value;
    byCause.set(cause, causeEntry);
    const sessionEntry = bySession.get(session) ?? emptyTransport();
    addCauseOutcome(sessionEntry, cause, value);
    bySession.set(session, sessionEntry);
    addCauseOutcome(total, cause, value);
  }
  const attributed = finalizeTransport(total);
  return {
    total: attributed,
    byCause: Object.fromEntries(
      [...byCause.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([cause, c]) => [
          cause,
          {
            read: Math.round(c.read),
            write: Math.round(c.write),
            total: Math.round(c.read + c.write),
          },
        ])
    ),
    bySession: Object.fromEntries(
      [...bySession.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([session, c]) => [session, finalizeTransport(c)])
    ),
    rollups: sessionRollups(bySession),
    oldBundleUnattributed: unattributedDelta(overall, attributed),
  };
}

export function summarizeSyncWorkByCohort(
  points: readonly MetricPoint[],
  window: TimeWindow
) {
  const cohorts = new Map<string, number>();
  let total = 0;
  const rows = counterIncrease(
    points,
    { name: SYNC_TARGET_METRIC.name, where: [] },
    window,
    ['app.sync.cohort']
  );
  for (const { labels, value } of rows) {
    if (value <= 0) continue;
    const cohort = labels['app.sync.cohort'] || 'unknown';
    cohorts.set(cohort, (cohorts.get(cohort) ?? 0) + value);
    total += value;
  }
  const rounded = Object.fromEntries(
    [...cohorts.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => [k, Math.round(v)])
  );
  const synthetic = cohorts.get('synthetic') ?? 0;
  const interactive =
    (cohorts.get('foreground') ?? 0) + (cohorts.get('background') ?? 0);
  return {
    cohorts: rounded,
    total: Math.round(total),
    syntheticShare: ratio(synthetic, total),
    interactiveShare: ratio(interactive, total),
  };
}
