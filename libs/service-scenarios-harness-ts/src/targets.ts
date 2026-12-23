import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import { FEEDBACK_TARGET } from '@pkgs/feedback-harness-ts/feedback-target';
import { MATCHMAKING_TARGET } from './matchmaking-target';
import { ROOM_TARGET } from './room-target';
import { SYNC_TARGET } from './sync-target';

export const SERVICE_TARGETS: readonly ScenarioTarget[] = [
  FEEDBACK_TARGET,
  ROOM_TARGET,
  MATCHMAKING_TARGET,
  SYNC_TARGET,
];
