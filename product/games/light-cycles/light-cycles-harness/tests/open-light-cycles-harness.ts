import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import type { OpenHarnessOptions } from '@product/test-world-harness/mode';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  LIGHT_CYCLES_DUEL_HARNESS_GAME,
  LIGHT_CYCLES_QUAD_HARNESS_GAME,
  LIGHT_CYCLES_TRIO_HARNESS_GAME,
} from '@product/light-cycles-harness/light-cycles-harness-game';

export const LIGHT_CYCLES_SYSTEM = gameSystem('light-cycles', [
  LIGHT_CYCLES_DUEL_HARNESS_GAME,
  LIGHT_CYCLES_TRIO_HARNESS_GAME,
  LIGHT_CYCLES_QUAD_HARNESS_GAME,
]);

export function openHarness(
  options?: OpenHarnessOptions
): Promise<OpenHarness> {
  return openGameHarness(LIGHT_CYCLES_SYSTEM, options);
}
