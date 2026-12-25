import { expect, test } from 'bun:test';
import { chessRules } from '@libs/chess-rules-shared-ts/chess-rules';
import { readStoredGame } from '@libs/chess-rules-shared-ts/stored-game';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { createHarnessIds } from '@pkgs/uuid-shared-ts/seeded-create-id';
import { Chess } from 'chess.js';

function playedBy(moves: string): Chess {
  const board = new Chess();
  for (const move of moves.split(' ')) board.move(move);
  return board;
}

function chessJsMoves(board: Chess) {
  return board.history({ verbose: true }).map((move) => ({
    action: move.lan,
    label: move.san,
    before: move.before,
    after: move.after,
  }));
}

function randomGame(seed: number): Chess {
  const board = new Chess();
  const random = createHarnessIds(seed).random;
  for (let ply = 0; ply < 160 && !board.isGameOver(); ply++) {
    const moves = board.moves();
    const lively = moves.filter((move) => /[x=O+#]/.test(move));
    const from = lively.length > 0 && random() < 0.4 ? lively : moves;
    board.move(present(from[Math.floor(random() * from.length)], 'a move'));
  }
  return board;
}

test.each(Array.from({ length: 24 }, (_, index) => index * 101 + 1))(
  'a stored game reads back exactly as chess.js records it at seed %i',
  (seed) => {
    const board = randomGame(seed);
    const expected = chessJsMoves(board);
    const read = readStoredGame(board.fen(), board.pgn());
    if (read !== null) expect(read.moves).toEqual(expected);
    expect(chessRules.moves(board.fen(), board.pgn(), [])).toEqual(expected);
  }
);

test.each([
  ['castling both ways', 'd4 d5 Nc3 Nf6 Bf4 e6 Qd2 Be7 O-O-O O-O'],
  ['en passant', 'e4 a6 e5 d5 exd6 cxd6'],
  ['an en passant square nobody can use', 'e4 e5 Nf3 d5'],
  ['promotions', 'a4 h5 a5 h4 a6 h3 axb7 hxg2 bxa8=N gxh1=Q'],
  ['a file hint', 'd4 d5 Nf3 Nf6 Nbd2 Nbd7'],
  ['a rank hint', 'Nf3 b5 Nd4 Nh6 Nxb5 Nf5 N1c3'],
  ['checkmate', 'f3 e5 g4 Qh4#'],
])('a stored game with %s is read directly', (_, moves) => {
  const board = playedBy(moves);
  const read = present(readStoredGame(board.fen(), board.pgn()), 'the game');
  expect(read.moves).toEqual(chessJsMoves(board));
  expect(read.moves.map((move) => move.label)).toEqual(moves.split(' '));
});

test.each([
  ['an illegal move', 'Nf3 e5', 'Nf3 Ke6'],
  ['a missing check', 'e4 f6 Qh5+', 'e4 f6 Qh5'],
  ['an invented check', 'e4 e5', 'e4 e5+'],
  ['mate written as check', 'f3 e5 g4 Qh4#', 'f3 e5 g4 Qh4+'],
  ['a missing capture', 'e4 d5 exd5', 'e4 d5 ed5'],
  ['an unnecessary hint', 'Nf3 e5', 'Ngf3 e5'],
  ['a missing hint', 'd4 d5 Nf3 Nf6 Nbd2', 'd4 d5 Nf3 Nf6 Nd2'],
])('a stored game with %s is left to the general parser', (_, moves, text) => {
  const board = playedBy(moves);
  const written = moves.split(' ');
  const tampered = text
    .split(' ')
    .reduce(
      (pgn, token, index) => pgn.replace(` ${written[index]} `, ` ${token} `),
      board.pgn()
    );
  expect(tampered).not.toBe(board.pgn());
  expect(readStoredGame(board.fen(), board.pgn())).not.toBeNull();
  expect(readStoredGame(board.fen(), tampered)).toBeNull();
});

test('only the exact text a finished standard game is stored as is read directly', () => {
  const board = playedBy('e4 e5 Nf3');
  const pgn = board.pgn();
  for (const other of [
    '1. e4 e5 2. Nf3 *',
    pgn.replace('[Site "?"]', '[Site "Oslo"]'),
    pgn.replace('2. Nf3', '3. Nf3'),
    pgn.replace('e4 e5', 'e4  e5'),
    pgn.replace('e5', 'e5 {book}'),
    pgn.replace(' *', ' 1-0'),
    pgn.replace(' *', ''),
  ])
    expect(readStoredGame(board.fen(), other)).toBeNull();
  expect(readStoredGame(playedBy('d4 e5 Nf3').fen(), pgn)).toBeNull();
});

function continued(board: Chess): Chess {
  const longer = new Chess();
  longer.loadPgn(board.pgn());
  longer.move(present(longer.moves()[0], 'a legal move'));
  return longer;
}

function shuffled(plies: number): Chess {
  const board = new Chess();
  const back = 'Nf3 Nf6 Ng1 Ng8'.split(' ');
  for (let ply = 0; ply < plies; ply++)
    board.move(present(back[ply % back.length], 'a knight move'));
  return board;
}

function bareKings(): Chess {
  const board = new Chess();
  const random = createHarnessIds(1).random;
  for (let ply = 0; ply < 2_000 && !board.isGameOver(); ply++) {
    const moves = board.moves();
    const captures = moves.filter((move) => move.includes('x'));
    const from = captures.length > 0 ? captures : moves;
    board.move(present(from[Math.floor(random() * from.length)], 'a move'));
  }
  return board;
}

test.each([
  ['a third repetition', shuffled(8), 'isThreefoldRepetition'],
  ['bare material', bareKings(), 'isInsufficientMaterial'],
] as const)(
  'a stored game that carries on after %s is refused',
  (_, finished, ending) => {
    expect(finished[ending]()).toBe(true);
    expect(chessRules.moves(finished.fen(), finished.pgn(), [])).toEqual(
      chessJsMoves(finished)
    );
    const longer = continued(finished);
    expect(readStoredGame(longer.fen(), longer.pgn())).toBeNull();
    expect(() => chessRules.moves(longer.fen(), longer.pgn(), [])).toThrow();
  }
);
