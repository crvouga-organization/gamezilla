import { describe } from 'bun:test';
import {
  CONTENT,
  CONTENT_TARGET,
} from '@product/game-puzzle-harness/content-system';
import { puzzleFeatureReplay } from '@product/game-puzzle-harness/feature-replay';
import './steps/index';
import { useContentWorld } from './steps/world';

const featureUri = 'product/puzzles/specs/keep-attempts.feature';
puzzleFeatureReplay({
  definition: CONTENT,
  target: CONTENT_TARGET,
  useWorld: useContentWorld,
  source: await Bun.file(
    new URL(`../../../../${featureUri}`, import.meta.url)
  ).text(),
  featureUri,
  packageName: '@product/game-puzzle-harness',
  story: 'A different action after undo replaces the redo choice',
  actions: [
    'arrangePersonalAttempt',
    'changeContentAttempt',
    'playTwoStepsThroughScreen',
  ],
});

const daily = 'product/puzzles/specs/daily-puzzle.feature';
const dailySource = await Bun.file(
  new URL(`../../../../${daily}`, import.meta.url)
).text();
describe('daily puzzles', () => {
  puzzleFeatureReplay({
    definition: CONTENT,
    target: CONTENT_TARGET,
    useWorld: useContentWorld,
    source: dailySource,
    featureUri: daily,
    packageName: '@product/game-puzzle-harness',
    story: 'The next UTC day brings another daily puzzle',
    actions: ['offerDailyPuzzles', 'solveDailyPuzzle', 'nextUtcDay'],
  });
});
