import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { MATCHMAKING_TARGET } from '@platform/matchmaking-harness/system';
import { ROOM_TARGET } from '@platform/room-harness/system';
import { SYNC_TARGET } from '@platform/sync-engine-harness/system';

export const SERVICE_TARGETS: readonly ScenarioTarget[] = [
  ROOM_TARGET,
  MATCHMAKING_TARGET,
  SYNC_TARGET,
];
