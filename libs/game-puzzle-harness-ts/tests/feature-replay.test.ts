import {
  CONTENT,
  CONTENT_TARGET,
} from '@libs/game-puzzle-harness-ts/content-system';
import { puzzleFeatureReplay } from '@libs/game-puzzle-harness-ts/feature-replay';
import './steps/index';
import { useContentWorld } from './steps/world';

const featureUri = 'specs/puzzles/keep-attempts.feature';
puzzleFeatureReplay({
  definition: CONTENT,
  target: CONTENT_TARGET,
  useWorld: useContentWorld,
  source: await Bun.file(
    new URL(`../../../${featureUri}`, import.meta.url)
  ).text(),
  featureUri,
  packageName: '@libs/game-puzzle-harness-ts',
  story: 'A different action after undo replaces the redo choice',
  actions: [
    'arrangePersonalAttempt',
    'changeContentAttempt',
    'playTwoStepsThroughScreen',
  ],
});
