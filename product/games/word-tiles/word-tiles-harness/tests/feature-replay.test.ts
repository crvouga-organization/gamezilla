import { puzzleFeatureReplay } from '@product/game-puzzle-harness/feature-replay';
import {
  WORD_TILES_TABLE,
  WORD_TILES_TABLE_TARGET,
} from '@product/word-tiles-harness/word-tiles-system';
import './steps/index';
import { useWordTilesWorld } from './steps/world';

const featureUri =
  'product/games/word-tiles/specs/word-tiles-challenges.feature';
puzzleFeatureReplay({
  definition: WORD_TILES_TABLE,
  target: WORD_TILES_TABLE_TARGET,
  useWorld: useWordTilesWorld,
  source: await Bun.file(
    new URL(`../../../../../${featureUri}`, import.meta.url)
  ).text(),
  featureUri,
  packageName: '@product/word-tiles-harness',
  story: 'Reaching the target solves the challenge',
  actions: ['openWordTilesChallenge', 'placeWordTilesWord'],
});
