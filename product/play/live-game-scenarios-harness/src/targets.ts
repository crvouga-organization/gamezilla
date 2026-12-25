import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { LIVE_DELIVERY_TARGET } from '@product/game-session-harness/live-network-system';
import { LIVE_GAMES_TARGET } from './race-target';

export const LIVE_GAME_TARGETS: readonly ScenarioTarget[] = [
  LIVE_GAMES_TARGET,
  LIVE_DELIVERY_TARGET,
];
