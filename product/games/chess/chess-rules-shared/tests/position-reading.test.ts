import { describe, expect, test } from 'bun:test';
import {
  chess960Initial,
  parseChess960,
} from '@product/chess-rules-shared/chess960-position';
import {
  chess960Castle,
  chess960Castles,
  drawnOnBoard,
  homeFiles,
  mayCastle,
  moveCount,
} from '@product/chess-rules-shared/position-reading';
import { knightForks } from '@product/chess-rules-shared/tactics';
import { DEFAULT_POSITION } from 'chess.js';

const READY = '4k3/8/8/8/8/8/8/R3K2R w HA - 0 9 960:518';
const BLACK_READY = 'r3k2r/8/8/8/8/8/8/4K3 b ha - 0 9 960:518';
const ONLY_CASTLE = 'k7/8/b7/8/4n3/7p/7P/6KR w H - 0 40 960:0';

describe('castling moves of a position', () => {
  test('a Chess960 king castles onto either of its own rooks', () => {
    expect(chess960Castles(READY)).toEqual([
      { uci: 'e1h1', san: 'O-O', king: 'e1' },
      { uci: 'e1a1', san: 'O-O-O', king: 'e1' },
    ]);
    expect(chess960Castles(BLACK_READY).map(({ king }) => king)).toEqual([
      'e8',
      'e8',
    ]);
    expect(chess960Castle(READY, 'e1a1')?.san).toBe('O-O-O');
    expect(chess960Castle(READY, 'e1g1')).toBeUndefined();
  });

  test('a standard position has no Chess960 castle', () => {
    expect(chess960Castles(DEFAULT_POSITION)).toEqual([]);
  });

  test('a castle counts as a move beside the ordinary ones', () => {
    const lost = READY.replace(' HA ', ' - ');
    expect(moveCount(READY)).toBe(moveCount(lost) + 2);
    expect(moveCount(DEFAULT_POSITION)).toBe(20);
  });

  test('capital rights belong to White and small ones to Black', () => {
    expect(mayCastle(READY, 'w')).toBe(true);
    expect(mayCastle(READY, 'b')).toBe(false);
    expect(mayCastle(BLACK_READY, 'b')).toBe(true);
    expect(mayCastle(READY.replace(' HA ', ' - '), 'w')).toBe(false);
  });
});

test.each([
  ['two kings alone', '8/8/4k3/8/8/4K3/8/8 w - - 0 1', true],
  ['fifty quiet moves', '4k3/8/8/8/8/8/8/R3K3 w - - 100 90', true],
  ['a player who can only castle', ONLY_CASTLE, false],
  ['that player without the right to', ONLY_CASTLE.replace(' H ', ' - '), true],
  ['the start', DEFAULT_POSITION, false],
])('a board is drawn or not: %s', (_, fen, drawn) => {
  expect(drawnOnBoard(fen)).toBe(drawn);
});

test('pieces have their home files in standard chess and in any start', () => {
  expect(homeFiles(DEFAULT_POSITION)).toEqual({ n: 'bg', b: 'cf', q: 'd' });
  expect(homeFiles(chess960Initial(518))).toEqual({ n: 'bg', b: 'cf', q: 'd' });
  expect(homeFiles(chess960Initial(0))).toEqual({ n: 'de', b: 'ab', q: 'c' });
});

test.each([
  ['a row too many', `8/${READY}`],
  ['no White king', READY.replace('R3K2R', 'R6R')],
])('a Chess960 position with %s is refused', (_, position) => {
  expect(parseChess960(READY)).not.toBeNull();
  expect(parseChess960(position)).toBeNull();
});

test('text that is no position has no forks', () => {
  expect(knightForks('no position')).toEqual([]);
});
