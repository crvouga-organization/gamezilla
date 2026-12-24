import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import type { OpenHarnessOptions } from '@product/test-world-harness/mode';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  QUORIDOR_FOUR_HARNESS_GAME,
  QUORIDOR_HARNESS_GAME,
  QUORIDOR_HILL_HARNESS_GAME,
} from '@product/quoridor-harness/quoridor-harness-game';

export const QUORIDOR_SYSTEM = gameSystem('quoridor', [
  QUORIDOR_FOUR_HARNESS_GAME,
  QUORIDOR_HARNESS_GAME,
  QUORIDOR_HILL_HARNESS_GAME,
]);

export function openHarness(
  options?: OpenHarnessOptions
): Promise<OpenHarness> {
  return openGameHarness(QUORIDOR_SYSTEM, options);
}
