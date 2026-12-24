import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import type { OpenHarnessOptions } from '@product/test-world-harness/mode';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { HEARTS_HARNESS_GAME } from '@product/hearts-harness/hearts-harness-game';

export const HEARTS_SYSTEM = gameSystem('hearts', [HEARTS_HARNESS_GAME]);

export function openHarness(
  options?: OpenHarnessOptions
): Promise<OpenHarness> {
  return openGameHarness(HEARTS_SYSTEM, options);
}
