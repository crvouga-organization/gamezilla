import { expect, test } from 'bun:test';
import {
  BOARD_SIZE,
  CENTER_CELL,
} from '@libs/word-tiles-shared-ts/word-tiles-board';
import { DEFAULT_LEXICON_KEY } from '@libs/word-tiles-shared-ts/word-tiles-lexicon';
import {
  encodePosition,
  newPosition,
} from '@libs/word-tiles-shared-ts/word-tiles-position';
import { wordTilesCompanionTip } from '../src/word-tiles-companion';

test('Word Tiles sees the bonus beside a word and prioritizes endgame pressure', () => {
  const start = newPosition(4, DEFAULT_LEXICON_KEY);
  expect(wordTilesCompanionTip(encodePosition(start), 'white')?.topic).toBe(
    'wordStart'
  );
  const board =
    start.board.slice(0, CENTER_CELL - 1) +
    'CAT' +
    start.board.slice(CENTER_CELL + 2);
  const game = { ...start, board, turn: 3 };
  expect(wordTilesCompanionTip(encodePosition(game), 'white')).toBeNull();
  expect(wordTilesCompanionTip(encodePosition(game), 'blue')?.topic).toBe(
    'wordBonus'
  );
  const end = { ...game, bag: 0 };
  expect(wordTilesCompanionTip(encodePosition(end), 'blue')?.topic).toBe(
    'wordEndgame'
  );
  expect(
    wordTilesCompanionTip(encodePosition({ ...game, bag: 3 }), 'blue')?.topic
  ).toBe('wordBag');
  expect(
    wordTilesCompanionTip(encodePosition({ ...end, scoreless: 5 }), 'blue')
  ).toMatchObject({
    topic: 'wordStall',
    urgent: true,
  });
});

test('notice an opening to cross two words with one letter', () => {
  const game = newPosition(2, DEFAULT_LEXICON_KEY);
  const cells = game.board.split('');
  cells.splice(CENTER_CELL - 1, 3, 'C', 'A', 'T');
  cells[CENTER_CELL + 1 + BOARD_SIZE] = 'O';
  const position = encodePosition({ ...game, board: cells.join('') });
  const tip = wordTilesCompanionTip(position, 'white');
  expect(tip?.topic).toBe('wordCross');
  expect(tip?.message).toContain('h9');
  cells[CENTER_CELL + 1 + 2 * BOARD_SIZE] = 'P';
  const next = encodePosition({ ...game, board: cells.join('') });
  expect(wordTilesCompanionTip(next, 'white')?.topic).toBe('wordBonus');
  expect(wordTilesCompanionTip(position, 'white')).toEqual(tip);
});
