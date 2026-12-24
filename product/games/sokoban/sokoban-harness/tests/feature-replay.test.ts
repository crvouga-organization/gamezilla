import { puzzleFeatureReplay } from '@product/game-puzzle-harness/feature-replay';
import {
  SOKOBAN,
  SOKOBAN_TARGET,
} from '@product/sokoban-harness/sokoban-system';
import './steps/index';
import { useSokobanWorld } from './steps/world';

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
