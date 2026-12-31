import { metrics } from '@opentelemetry/api';
import { assert } from '@platform/assert-shared/singleton';
import { ATTR } from '@platform/observability-shared/attributes';
import type { RoomUsageSummary } from '@product/room-app-server/create-room-server-durable-object';

type UsageMetricField =
  | 'storageWrites'
  | 'storageReads'
  | 'connectionsOpened'
  | 'commandsHandled'
  | 'awakeMs'
  | 'hibernationRestores';

type UsageMetricSpec = {
  readonly field: UsageMetricField;
  readonly name: string;
  readonly description: string;
  readonly unit: string;
};

const ROOM_USAGE_METRICS: readonly UsageMetricSpec[] = [
  {
    field: 'storageWrites',
    name: 'room.usage.storage_writes',
    description: 'DO storage writes per room usage summary',
    unit: '{write}',
  },
  {
    field: 'storageReads',
    name: 'room.usage.storage_reads',
    description: 'DO storage reads per room usage summary',
    unit: '{read}',
  },
  {
    field: 'connectionsOpened',
    name: 'room.usage.connections_opened',
    description: 'WebSocket connections opened per room usage summary',
    unit: '{connection}',
  },
  {
    field: 'commandsHandled',
    name: 'room.usage.commands_handled',
    description: 'Room commands handled per room usage summary',
    unit: '{command}',
  },
  {
    field: 'awakeMs',
    name: 'room.usage.awake_ms',
    description: 'Active room duration in ms per room usage summary',
    unit: 'ms',
  },
  {
    field: 'hibernationRestores',
    name: 'room.usage.hibernation_restores',
    description: 'Hibernation restores per room usage summary',
    unit: '{restore}',
  },
];

export function recordRoomUsageSummary(summary: RoomUsageSummary): void {
  assert.nonEmptyString(
    summary.moduleName,
    'room usage summary moduleName must be non-empty'
  );
  const meter = metrics.getMeter('@pkgs/observability');
  const attributes = { [ATTR.APP_ROOM_MODULE]: summary.moduleName };
  for (const spec of ROOM_USAGE_METRICS) {
    const value = summary[spec.field];
    assert.ok(
      Number.isFinite(value) && value >= 0,
      `${spec.name} must be a finite non-negative number`
    );
    if (value === 0) continue;
    meter
      .createCounter(spec.name, {
        description: spec.description,
        unit: spec.unit,
      })
      .add(value, attributes);
  }
}
