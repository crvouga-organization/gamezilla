import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import type { OpenHarnessOptions } from '@product/test-world-harness/mode';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { PONG_HARNESS_GAME } from '@product/pong-harness/pong-harness-game';

export const PONG_SYSTEM = gameSystem('pong', [PONG_HARNESS_GAME]);

export function openHarness(
  options?: OpenHarnessOptions
): Promise<OpenHarness> {
  return openGameHarness(PONG_SYSTEM, options);
}
