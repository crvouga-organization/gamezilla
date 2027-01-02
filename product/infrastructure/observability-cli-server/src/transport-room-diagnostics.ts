import type { MetricSource } from '@platform/observability-archive-shared/metric-archive';
import { counterIncrease } from '@platform/observability-archive-shared/metric-query';
import type { TimeWindow } from '@platform/observability-archive-shared/metric-selector';
import type { MetricPoint } from '@platform/observability-archive-shared/otlp-metric-points';
import { ATTR } from '@platform/observability-shared/attributes';
import { SYNC_TRANSPORT_METRIC } from '@platform/observability-shared/metric-contract';
import { safeName } from './production-diagnostics';

const WINDOW_HOURS = 24;
const WINDOW_MS = WINDOW_HOURS * 3_600_000;
const MAX_ROOM_MODULES = 20;

const ROOM_USAGE_SPECS = [
  { field: 'storageWrites', name: 'room.usage.storage_writes' },
  { field: 'storageReads', name: 'room.usage.storage_reads' },
  { field: 'connectionsOpened', name: 'room.usage.connections_opened' },
  { field: 'commandsHandled', name: 'room.usage.commands_handled' },
  { field: 'awakeMs', name: 'room.usage.awake_ms' },
  { field: 'hibernationRestores', name: 'room.usage.hibernation_restores' },
] as const;

type RoomUsageField = (typeof ROOM_USAGE_SPECS)[number]['field'];

export const TRANSPORT_ROOM_METRIC_NAMES: readonly string[] = [
  SYNC_TRANSPORT_METRIC.name,
  ...ROOM_USAGE_SPECS.map((spec) => spec.name),
];

type TransportCounts = {
  http: number;
  fallback: number;
  socketOk: number;
  socketError: number;
};

type TransportBucketSummary = {
  readonly http: number;
  readonly fallback: number;
  readonly socketOk: number;
  readonly socketError: number;
  readonly total: number;
  readonly socketShare: number | null;
};

type RoomUsageCounts = Record<RoomUsageField, number>;

type RoomUsageDerived = RoomUsageCounts & {
  readonly awakeMsPerCommand: number | null;
  readonly storageWritesPerConnection: number | null;
  readonly commandsPerConnection: number | null;
  readonly storageWritesPerCommand: number | null;
};

type RoomUsageModuleSummary = RoomUsageDerived & {
  readonly module: string;
};

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function ratio(numerator: number, denominator: number): number | null {
  return denominator > 0 ? round4(numerator / denominator) : null;
}

function emptyTransport(): TransportCounts {
  return { http: 0, fallback: 0, socketOk: 0, socketError: 0 };
}

function addTransportOutcome(
  target: TransportCounts,
  outcome: string,
  value: number
): void {
  if (outcome === 'http') target.http += value;
  else if (outcome === 'fallback') target.fallback += value;
  else if (outcome === 'socket_ok') target.socketOk += value;
  else if (outcome === 'socket_error') target.socketError += value;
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

function summarizeSyncTransport(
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
    if (stage === 'read') addTransportOutcome(read, outcome, value);
    else if (stage === 'write') addTransportOutcome(write, outcome, value);
    else continue;
    addTransportOutcome(total, outcome, value);
  }
  return {
    read: finalizeTransport(read),
    write: finalizeTransport(write),
    total: finalizeTransport(total),
  };
}

function emptyRoomCounts(): RoomUsageCounts {
  return {
    storageWrites: 0,
    storageReads: 0,
    connectionsOpened: 0,
    commandsHandled: 0,
    awakeMs: 0,
    hibernationRestores: 0,
  };
}

function finalizeRoomCounts(counts: RoomUsageCounts): RoomUsageDerived {
  const storageWrites = Math.round(counts.storageWrites);
  const storageReads = Math.round(counts.storageReads);
  const connectionsOpened = Math.round(counts.connectionsOpened);
  const commandsHandled = Math.round(counts.commandsHandled);
  const awakeMs = Math.round(counts.awakeMs);
  const hibernationRestores = Math.round(counts.hibernationRestores);
  return {
    storageWrites,
    storageReads,
    connectionsOpened,
    commandsHandled,
    awakeMs,
    hibernationRestores,
    awakeMsPerCommand: ratio(awakeMs, commandsHandled),
    storageWritesPerConnection: ratio(storageWrites, connectionsOpened),
    commandsPerConnection: ratio(commandsHandled, connectionsOpened),
    storageWritesPerCommand: ratio(storageWrites, commandsHandled),
  };
}

function summarizeRoomUsage(
  points: readonly MetricPoint[],
  window: TimeWindow
) {
  const byModule = new Map<string, RoomUsageCounts>();
  const total = emptyRoomCounts();
  for (const spec of ROOM_USAGE_SPECS) {
    const rows = counterIncrease(
      points,
      { name: spec.name, where: [] },
      window,
      [ATTR.APP_ROOM_MODULE]
    );
    for (const { labels, value } of rows) {
      if (value <= 0) continue;
      const name = safeName(labels[ATTR.APP_ROOM_MODULE] ?? null) ?? 'unknown';
      const entry = byModule.get(name) ?? emptyRoomCounts();
      entry[spec.field] += value;
      byModule.set(name, entry);
      total[spec.field] += value;
    }
  }
  const sorted: RoomUsageModuleSummary[] = [...byModule.entries()]
    .map(([module, counts]) => ({ module, ...finalizeRoomCounts(counts) }))
    .sort(
      (a, b) =>
        b.commandsHandled - a.commandsHandled ||
        (a.module < b.module ? -1 : a.module > b.module ? 1 : 0)
    );
  return {
    modulesCapped: sorted.length > MAX_ROOM_MODULES,
    total: finalizeRoomCounts(total),
    modules: sorted.slice(0, MAX_ROOM_MODULES),
  };
}

export function summarizeTransportAndRoomMetrics(
  points: readonly MetricPoint[],
  window: TimeWindow
) {
  return {
    syncTransport: summarizeSyncTransport(points, window),
    roomUsage: summarizeRoomUsage(points, window),
  };
}

export async function collectTransportAndRoomDiagnostics(
  metrics: MetricSource,
  endSeconds: number
) {
  const endMs = endSeconds * 1_000;
  const window: TimeWindow = { fromMs: endMs - WINDOW_MS, toMs: endMs };
  const points = await metrics.points(window, TRANSPORT_ROOM_METRIC_NAMES);
  return {
    endUtc: new Date(endMs).toISOString(),
    windowHours: WINDOW_HOURS,
    ...summarizeTransportAndRoomMetrics(points, window),
  };
}
