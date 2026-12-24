import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import type { OpenHarnessOptions } from '@product/test-world-harness/mode';
import { OBSERVATORY_HARNESS_SLICE } from '@product/observatory-actions-harness/observatory-harness-slice';
import { SYNTHETIC_POPULATION_HARNESS_SLICE } from '@product/synthetic-population-harness/synthetic-population-harness-slice';

export const SYNTHETIC_POPULATION_SYSTEM = gameSystem(
  'synthetic-population',
  HARNESS_GAMES,
  {
    beside: [SYNTHETIC_POPULATION_HARNESS_SLICE, OBSERVATORY_HARNESS_SLICE],
    product: {
      secretValues: {
        POPULATION_WORKER_TOKEN:
          'synthetic-population-spec-worker-token-0123456789abcdef',
      },
    },
  }
);

export function openHarness(options?: OpenHarnessOptions) {
  return openGameHarness(SYNTHETIC_POPULATION_SYSTEM, options);
}
