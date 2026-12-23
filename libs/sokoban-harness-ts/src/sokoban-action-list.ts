import { BUILDER_ACTIONS } from '@libs/game-puzzle-harness-ts/builder-session';
import { SOKOBAN_BUILDING_ACTIONS } from './sokoban-building';
import { SOKOBAN_PLAY_ACTIONS } from './sokoban-play';
import { SOKOBAN_PROOF_ACTIONS } from './sokoban-proof';
import {
  closeSokobanResult,
  focusSokobanBoard,
  reopenSokobanSolution,
  reviewSokobanSolution,
} from './sokoban-review';
import {
  retryPositionSave,
  stepRightWithoutSaving,
} from './sokoban-save-retry';
import {
  SOKOBAN_STARTER_ACTIONS,
  takeShippedPacksOffline,
} from './sokoban-starter';

export const SOKOBAN_ACTIONS = [
  focusSokobanBoard,
  closeSokobanResult,
  reopenSokobanSolution,
  reviewSokobanSolution,
  retryPositionSave,
  stepRightWithoutSaving,
  takeShippedPacksOffline,
  ...BUILDER_ACTIONS,
  ...SOKOBAN_PLAY_ACTIONS,
  ...SOKOBAN_BUILDING_ACTIONS,
  ...SOKOBAN_PROOF_ACTIONS,
  ...SOKOBAN_STARTER_ACTIONS,
] as const;
