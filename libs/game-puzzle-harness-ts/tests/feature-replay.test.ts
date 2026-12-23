import { describe } from 'bun:test';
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

const daily = 'specs/puzzles/daily-puzzle.feature';
const dailySource = await Bun.file(
  new URL(`../../../${daily}`, import.meta.url)
).text();
describe('daily puzzles', () => {
  puzzleFeatureReplay({
    definition: CONTENT,
    target: CONTENT_TARGET,
    useWorld: useContentWorld,
    source: dailySource,
    featureUri: daily,
    packageName: '@libs/game-puzzle-harness-ts',
    story: 'The next UTC day brings another daily puzzle',
    actions: ['offerDailyPuzzles', 'solveDailyPuzzle', 'nextUtcDay'],
  });
});
