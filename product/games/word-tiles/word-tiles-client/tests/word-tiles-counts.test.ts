import { expect, test } from 'bun:test';
import {
  pointsText,
  tilesText,
} from '@product/word-tiles-client/word-tiles-counts';

// regression: one-of-something-reads-like-several
test('one point and one tile are not spoken of like several', () => {
  expect([0, 1, 2].map(pointsText)).toEqual([
    '0 points',
    '1 point',
    '2 points',
  ]);
  expect([0, 1, 7].map(tilesText)).toEqual(['0 tiles', '1 tile', '7 tiles']);
});
