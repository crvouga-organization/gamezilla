import { expect, test } from 'bun:test';
import { executionDigest } from '@platform/deterministic-scenario-shared/outcome';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { puzzleFeatureReplay } from '@product/game-puzzle-harness/feature-replay';
import {
  SOKOBAN,
  SOKOBAN_TARGET,
} from '@product/sokoban-harness/sokoban-system';
import './steps/index';
import { useSokobanWorld } from './steps/world';

test('opening the editor after a restart takes the same virtual time on first use and replay', async () => {
  const first = await replayScenario(
    SOKOBAN_TARGET,
    {
      target: SOKOBAN_TARGET.id,
      fidelity: 'in-process',
      seed: 1638962411,
      network: null,
      input: null,
      decisions: null,
      steps: [
        { action: 'reopenContentDevice', args: ['alice:phone'] },
        {
          action: 'buildSokobanBoard',
          args: [
            [
              ['', 'A', 'B', 'C', 'D', 'E'],
              ['1', 'worker', 'floor', 'floor', 'crate', 'goal'],
            ],
          ],
        },
      ],
    },
    null
  );
  expect(first.failure).toBeNull();
  expect(first.commands.applied).toBe(2);
  const replay = await replayScenario(SOKOBAN_TARGET, first.scenario, null);
  expect(replay.timeline).toEqual(first.timeline);
  expect(executionDigest(replay)).toBe(executionDigest(first));
});

const featureUri = 'product/games/sokoban/specs/move-and-push.feature';
puzzleFeatureReplay({
  definition: SOKOBAN,
  target: SOKOBAN_TARGET,
  useWorld: useSokobanWorld,
  source: await Bun.file(
    new URL(`../../../../../${featureUri}`, import.meta.url)
  ).text(),
  featureUri,
  packageName: '@product/sokoban-harness',
  story: 'A push moves the crate and the worker one square',
  actions: ['playOwnSokobanBoard', 'moveSokobanWorker'],
});
