import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import { MATCHMAKING_TARGET } from '@pkgs/matchmaking-root-harness-ts/system';
import { ROOM_TARGET } from '@pkgs/room-root-harness-ts/system';
import { SYNC_TARGET } from '@pkgs/sync-engine-harness-ts/system';

export const SERVICE_TARGETS: readonly ScenarioTarget[] = [
  ROOM_TARGET,
  MATCHMAKING_TARGET,
  SYNC_TARGET,
];
