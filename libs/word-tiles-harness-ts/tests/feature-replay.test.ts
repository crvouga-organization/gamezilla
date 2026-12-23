import { puzzleFeatureReplay } from '@libs/game-puzzle-harness-ts/feature-replay';
import {
  WORD_TILES_TABLE,
  WORD_TILES_TABLE_TARGET,
} from '@libs/word-tiles-harness-ts/word-tiles-system';
import './steps/index';
import { useWordTilesWorld } from './steps/world';

const featureUri = 'specs/word-tiles/word-tiles-challenges.feature';
puzzleFeatureReplay({
  definition: WORD_TILES_TABLE,
  target: WORD_TILES_TABLE_TARGET,
  useWorld: useWordTilesWorld,
  source: await Bun.file(
    new URL(`../../../${featureUri}`, import.meta.url)
  ).text(),
  featureUri,
  packageName: '@libs/word-tiles-harness-ts',
  story: 'Reaching the target solves the challenge',
  actions: ['openWordTilesChallenge', 'placeWordTilesWord'],
});
