import { puzzleFeatureReplay } from '@libs/game-puzzle-harness-ts/feature-replay';
import {
  SOKOBAN,
  SOKOBAN_TARGET,
} from '@libs/sokoban-harness-ts/sokoban-system';
import './steps/index';
import { useSokobanWorld } from './steps/world';

const featureUri = 'specs/sokoban/move-and-push.feature';
puzzleFeatureReplay({
  definition: SOKOBAN,
  target: SOKOBAN_TARGET,
  useWorld: useSokobanWorld,
  source: await Bun.file(
    new URL(`../../../${featureUri}`, import.meta.url)
  ).text(),
  featureUri,
  packageName: '@libs/sokoban-harness-ts',
  story: 'A push moves the crate and the worker one square',
  actions: ['playOwnSokobanBoard', 'moveSokobanWorker'],
});
