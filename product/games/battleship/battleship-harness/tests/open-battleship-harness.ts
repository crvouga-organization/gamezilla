import { BATTLESHIP_HARNESS_GAME } from '@product/battleship-harness/battleship-harness-game';
import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import type { OpenHarnessOptions } from '@product/test-world-harness/mode';
import type { OpenHarness } from '@product/test-world-harness/open-harness';

export const BATTLESHIP_SYSTEM = gameSystem('battleship', [
  BATTLESHIP_HARNESS_GAME,
]);

export function openHarness(
  options?: OpenHarnessOptions
): Promise<OpenHarness> {
  return openGameHarness(BATTLESHIP_SYSTEM, options);
}
