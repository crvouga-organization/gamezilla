import { expect, spyOn, test } from 'bun:test';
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

const match = {
  participants: [
    { name: 'Ada', rating: null },
    { name: 'Sam', rating: null },
  ],
  outcome: 'draw',
  reason: 'repetition',
  timeControl: { minutes: 65, incrementSeconds: 2, daysPerMove: 0 },
} as const;

test('PGN clocks follow measured plies across gaps and repeated positions', () => {
  const board = new Chess();
  const moves = ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8'];
  for (const move of moves) board.move(move);
  const original = board.pgn();
  const pgn = chessRecord(board, {
    ...match,
    turnTimes: [
      null,
      null,
      { side: 'white', remainingMs: 3_901_005, spentMs: 995 },
      { side: 'black', remainingMs: 3_902_000, spentMs: 0 },
      null,
      null,
      null,
      { side: 'black', remainingMs: 0, spentMs: 61_008 },
    ],
  });
  const read = new Chess();
  read.loadPgn(pgn, { strict: true });
  expect(read.history()).toEqual(moves);
  expect(read.isThreefoldRepetition()).toBe(true);
  const positions = read.history({ verbose: true }).map((move) => move.after);
  const notes = read.getComments().map(({ fen, comment }) => ({
    ply: positions.indexOf(fen) + 1,
    comment,
  }));
  expect(notes).toEqual([
    { ply: 3, comment: '[%clk 1:05:01.005] [%emt 0:00:00.995]' },
    { ply: 4, comment: '[%clk 1:05:02.000] [%emt 0:00:00.000]' },
    { ply: 8, comment: '[%clk 0:00:00.000] [%emt 0:01:01.008]' },
  ]);
  expect(board.pgn()).toBe(original);
});

test('timed PGN retains headers and notes from a black-to-move setup', () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 24';
  const board = new Chess(fen);
  board.setHeader('Site', 'Club');
  board.setComment('Start');
  board.move('Nf6');
  board.setComment('Develop');
  board.move('Nf3');
  board.setComment('Reply');
  const pgn = chessRecord(board, {
    ...match,
    turnTimes: [{ side: 'black', remainingMs: 59_800, spentMs: 200 }, null],
  });
  const read = new Chess();
  read.loadPgn(pgn, { strict: true });
  expect(read.getHeaders()).toMatchObject({
    Site: 'Club',
    SetUp: '1',
    FEN: fen,
  });
  expect(read.history()).toEqual(['Nf6', 'Nf3']);
  expect(read.getComments().map(({ comment }) => comment)).toEqual([
    'Start',
    'Develop [%clk 0:00:59.800] [%emt 0:00:00.200]',
    'Reply',
  ]);
});

test('misaligned or invalid readings leave the whole PGN untimed', () => {
  const board = new Chess();
  board.move('e4');
  board.move('e5');
  board.setComment('Main line');
  const plain = chessRecord(board, match);
  const white = { side: 'white', remainingMs: 60_000, spentMs: 100 } as const;
  for (const turnTimes of [
    [white],
    [white, null, null],
    [white, white],
    [white, { ...white, side: 'black', spentMs: -1 }],
    [null, null],
  ] as const)
    expect(chessRecord(board, { ...match, turnTimes })).toBe(plain);
});

test('untimed exports skip replay and preserve the original board', () => {
  const board = new Chess();
  board.move('d4');
  board.setHeader('Event', 'Club match');
  const original = board.pgn();
  const history = spyOn(board, 'history');
  try {
    const plain = chessRecord(board, match);
    expect(chessRecord(board, { ...match, turnTimes: [null] })).toBe(plain);
    expect(history.mock.calls).toHaveLength(0);
    expect(board.pgn()).toBe(original);
  } finally {
    history.mockRestore();
  }
});

test('re-export replaces measured clock tags exactly once without losing notes or gap metadata', () => {
  const board = new Chess();
  board.move('e4');
  board.setComment('Central [%clk 0:01:30] push [%emt 0:00:01.2] [%eval 0.3]');
  board.move('e5');
  board.setComment('Reply [%clk 0:01:28.70]');
  const data = {
    ...match,
    turnTimes: [{ side: 'white', remainingMs: 88_800, spentMs: 1_200 }, null],
  } as const;
  const pgn = chessRecord(board, data);
  const restored = new Chess();
  restored.loadPgn(pgn, { strict: true });
  expect(restored.getComments().map(({ comment }) => comment)).toEqual([
    'Central push [%eval 0.3] [%clk 0:01:28.800] [%emt 0:00:01.200]',
    'Reply [%clk 0:01:28.70]',
  ]);
  expect(chessRecord(restored, data)).toBe(pgn);
});
