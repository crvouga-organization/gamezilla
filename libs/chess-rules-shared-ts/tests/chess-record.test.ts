import { expect, test } from 'bun:test';
import { chessRecord } from '@libs/chess-rules-shared-ts/chess-record';
import { Chess } from 'chess.js';

test.each([
  ['local', 'Local chess'],
  ['bot', 'Chess vs bot'],
] as const)('%s chess has a distinct PGN event', (mode, event) => {
  const board = new Chess();
  board.move('e4');
  const pgn = chessRecord(board, {
    mode,
    participants: [
      { name: 'Sam', rating: null },
      { name: 'Alex', rating: null },
    ],
    outcome: 'white',
    reason: 'resignation',
    timeControl: null,
  });
  const read = new Chess();
  read.loadPgn(pgn, { strict: true });
  expect(read.getHeaders()['Event']).toBe(event);
  expect(read.history()).toEqual(['e4']);
});
