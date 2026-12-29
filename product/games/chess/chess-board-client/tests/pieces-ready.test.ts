import { expect, test } from 'bun:test';
import {
  figureBackground,
  prepareFigures,
} from '../src/chess-board-pieces/figures';

const PIECES = [
  'wp',
  'wn',
  'wb',
  'wr',
  'wq',
  'wk',
  'bp',
  'bn',
  'bb',
  'br',
  'bq',
  'bk',
] as const;

// regression: chess-pieces-made-inside-the-first-frame
test('every piece is loaded beforehand under the address its square paints', () => {
  const ready = prepareFigures().map((picture) => `url("${picture.src}")`);
  expect(ready.toSorted()).toEqual(
    PIECES.map((piece) => figureBackground(piece)).toSorted()
  );
  expect(prepareFigures()).toBe(prepareFigures());
});
