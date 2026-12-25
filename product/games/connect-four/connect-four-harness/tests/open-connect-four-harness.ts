import { CONNECT_FOUR_HARNESS_GAME } from '@product/connect-four-harness/connect-four-harness-game';
import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import type { OpenHarnessOptions } from '@product/test-world-harness/mode';
import type { OpenHarness } from '@product/test-world-harness/open-harness';

export const CONNECT_FOUR_SYSTEM = gameSystem('connect-four', [
  CONNECT_FOUR_HARNESS_GAME,
]);

export function openHarness(
  options?: OpenHarnessOptions
): Promise<OpenHarness> {
  return openGameHarness(CONNECT_FOUR_SYSTEM, options);
}
