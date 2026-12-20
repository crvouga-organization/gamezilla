import { expect, test } from 'bun:test';
import { LocalGame } from '../src/local-game';

test('a move and computer reply undo together, without persisting a game', () => {
  const game = new LocalGame();
  const start = game.chess.fen();
  game.choose('e2');
  expect(game.options.map((move) => move.to)).toContain('e4');
  game.choose('e4');
  expect(game.chess.history()).toHaveLength(2);
  expect(game.status()).toBe('White to move');
  expect(new LocalGame().chess.fen()).toBe(start);
  expect(game.undo()).toBe('e2');
  expect(game.undo()).toBeUndefined();
  expect(game.chess.fen()).toBe(start);
});

test('two people can play to checkmate and start again', () => {
  const game = new LocalGame();
  game.reset(false);
  for (const square of [
    'f2',
    'f3',
    'e7',
    'e5',
    'g2',
    'g4',
    'd8',
    'h4',
  ] as const)
    game.choose(square);
  expect(game.status()).toBe('Black wins by checkmate');
  expect(game.undo()).toBe('d8');
  expect(game.status()).toBe('Black to move');
  game.reset(true);
  expect(game.status()).toBe('White to move');
  expect(game.chess.history()).toEqual([]);
});

test('illegal moves are ignored and promotion waits for the selected piece', () => {
  const game = new LocalGame();
  game.reset(false);
  game.choose('e2');
  game.choose('e5');
  expect(game.chess.history()).toEqual([]);
  game.chess.load('7k/P7/8/8/8/8/8/7K w - - 0 1');
  game.choose('a7');
  game.choose('a8');
  expect(game.status()).toBe('Choose a promotion piece');
  game.promote('k');
  expect(game.promotion).toBe('a8');
  game.promote('r');
  expect(game.chess.get('a8')?.type).toBe('r');
  expect(game.status()).toBe('Black to move · Check');
});
