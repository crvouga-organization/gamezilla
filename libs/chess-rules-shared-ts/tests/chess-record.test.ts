import { expect, test } from 'bun:test';
import { chessRecord } from '@libs/chess-rules-shared-ts/chess-record';
import { Chess } from 'chess.js';

test.each([
  ['space', 'Private chess'],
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

test('PGN player tags stay on one line and preserve rated match metadata', () => {
  const board = new Chess();
  board.move('d4');
  board.move('d5');
  const pgn = chessRecord(board, {
    participants: [
      { name: 'Ada\r\nGuest', rating: '1485?' },
      { name: 'Zoë\u2028“Sage”', rating: '1510' },
    ],
    outcome: 'black',
    reason: 'timeout',
    timeControl: { minutes: 5, incrementSeconds: 2, daysPerMove: 0 },
  });
  const read = new Chess();
  read.loadPgn(pgn, { strict: true });
  expect(read.getHeaders()).toMatchObject({
    Event: 'Multiplayer chess',
    White: 'Ada Guest',
    Black: 'Zoë “Sage”',
    WhiteElo: '1485',
    BlackElo: '1510',
    Result: '0-1',
    TimeControl: '300+2',
    Termination: 'time forfeit',
  });
  expect(read.history()).toEqual(['d4', 'd5']);
});
