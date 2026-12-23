import { LIVE_DELIVERY_TARGET } from '@libs/game-session-harness-ts/live-network-system';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import { LIVE_GAMES_TARGET } from './race-target';

export const LIVE_GAME_TARGETS: readonly ScenarioTarget[] = [
  LIVE_GAMES_TARGET,
  LIVE_DELIVERY_TARGET,
];
