import type { MetricSource } from '@platform/observability-archive-shared/metric-archive';
import { counterIncrease } from '@platform/observability-archive-shared/metric-query';
import type { TimeWindow } from '@platform/observability-archive-shared/metric-selector';
import type { MetricPoint } from '@platform/observability-archive-shared/otlp-metric-points';
import { ATTR } from '@platform/observability-shared/attributes';
import {
  SYNC_TARGET_METRIC,
  SYNC_TRANSPORT_CAUSE_METRIC,
  SYNC_TRANSPORT_METRIC,
} from '@platform/observability-shared/metric-contract';
import { safeName } from './production-diagnostics';
import {
  ratio,
  summarizeSyncTransport,
  summarizeSyncTransportCauses,
  summarizeSyncWorkByCohort,
} from './sync-transport-breakdown';

const WINDOW_HOURS = 24;
const HOUR_MS = 3_600_000;
const WINDOW_MS = WINDOW_HOURS * HOUR_MS;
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
  SYNC_TRANSPORT_CAUSE_METRIC.name,
  SYNC_TARGET_METRIC.name,
  ...ROOM_USAGE_SPECS.map((spec) => spec.name),
];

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

function summarizeTransportWindow(
  points: readonly MetricPoint[],
  window: TimeWindow
) {
  const syncTransport = summarizeSyncTransport(points, window);
  return {
    syncTransport,
    syncTransportCauses: summarizeSyncTransportCauses(
      points,
      window,
      syncTransport.total
    ),
    syncWorkByCohort: summarizeSyncWorkByCohort(points, window),
  };
}

export function summarizeTransportAndRoomMetrics(
  points: readonly MetricPoint[],
  window: TimeWindow
) {
  const lastHourWindow: TimeWindow = {
    fromMs: Math.max(window.fromMs, window.toMs - HOUR_MS),
    toMs: window.toMs,
  };
  return {
    ...summarizeTransportWindow(points, window),
    lastHour: {
      windowHours: 1,
      ...summarizeTransportWindow(points, lastHourWindow),
    },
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
