import { expect, test } from 'bun:test';
import { chessTurnGame } from '@product/chess-game-shared/chess-game';
import { chessPresentation } from '../src/chess-game-presentation';

test('check is attributed to the player to move even with extra FEN spacing', () => {
  const status = chessPresentation.frame.turnStatus;
  const position = '4k3/8/8/8/8/8/4R3/4K3  b - - 0 1';
  expect(status?.(position, 'black', [], () => null)).toBe('You are in check.');
  expect(
    status?.(position, 'white', [], (side) => (side === 'black' ? 'Sam' : null))
  ).toBe('Sam is in check.');
});

function key(...actions: string[]) {
  const position = chessTurnGame.rules.replay(actions, actions.length);
  const value = chessPresentation.historyPositionKey?.(position);
  if (!value) throw new Error('Missing chess history position key');
  return value;
}

test('chess history merges transpositions despite different move clocks', () => {
  const opening = key('e2e3', 'g8f6', 'g1f3', 'e7e6');
  expect(key('g1f3', 'e7e6', 'e2e3', 'g8f6')).toBe(opening);
  expect(key('g1f3', 'g8f6', 'f3g1', 'f6g8')).toBe(key());
  expect(key('e2e3', 'g8f6', 'b1c3', 'e7e6')).not.toBe(opening);
});

test('returning the pieces with the other side to move changes the key', () => {
  const start = ['e2e3', 'g8f6'];
  expect(key(...start, 'f1e2', 'f6g8', 'e2d3', 'g8f6', 'd3f1')).not.toBe(
    key(...start)
  );
});

test('a rook round trip loses castling rights even on an identical board', () => {
  expect(key('h2h3', 'g8f6', 'h1h2', 'f6g8', 'h2h1')).not.toBe(
    key('h2h3', 'g8f6', 'g1f3', 'f6g8', 'f3g1')
  );
});

test('only an immediate reply to d7-d5 allows en passant on d6', () => {
  expect(key('e2e4', 'a7a6', 'e4e5', 'd7d5')).not.toBe(
    key('e2e4', 'd7d5', 'e4e5', 'a7a6')
  );
});
