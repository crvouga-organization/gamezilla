import { expect, test } from 'bun:test';
import { chooseChessMove } from '@libs/chess-rules-shared-ts/automated-move';
import {
  chessBots,
  chessGameRecord,
  chessPositionDraw,
  chessRules,
} from '@libs/chess-rules-shared-ts/chess-rules';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { GameRecordMetadata } from '@pkgs/turn-game-shared-ts/game-rules';
import { Chess } from 'chess.js';

const start = chessRules.initial();
const e4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const metadata: GameRecordMetadata = {
  participants: [
    { name: 'Ada', rating: null },
    { name: 'Bo', rating: null },
  ],
  outcome: 'white',
  reason: 'resignation',
  timeControl: null,
};

test('move lists and exported records reject snapshots belonging to a different opening', () => {
  const d4 = present(chessRules.play(start, 'd2d4', '', []), 'd4');
  expect(() => chessRules.moves(e4, d4.history, [])).toThrow();
  expect(() => chessRules.moves(e4, '', ['d2d4'])).toThrow();
  expect(() => chessRules.moves(d4.position, d4.history, ['e2e4'])).toThrow();
  expect(() => chessGameRecord(e4, d4.history, metadata)).toThrow();
  expect(chessRules.moves(d4.position, d4.history, [])[0]?.action).toBe('d2d4');
});

test('exporting a finished PGN never changes the live replay cache or its tags', () => {
  const first = present(chessRules.play(start, 'e2e4', '', []), 'e4');
  const exportText = chessGameRecord(first.position, first.history, metadata);
  expect(exportText).toContain('[White "Ada"]');
  expect(exportText).toEndWith('1. e4 1-0');
  const resumed = present(chessRules.play(e4, 'e7e5', first.history, []), 'e5');
  expect(resumed.history).toContain('[White "?"]');
  expect(resumed.history).toEndWith('1. e4 e5 *');
});

test('a setup PGN preserves the original black turn and clocks across export', () => {
  const initial = '4k3/8/8/8/8/8/R7/4K3 b - - 98 44';
  const history = `[SetUp "1"]\n[FEN "${initial}"]\n\n44... Ke7 *`;
  const final = '8/4k3/8/8/8/8/R7/4K3 w - - 99 45';
  const archived = new Chess();
  archived.loadPgn(chessGameRecord(final, history, metadata));
  expect(archived.fen()).toBe(final);
  expect(chessRules.moves(final, history, ['e8e7'])).toEqual([
    { action: 'e8e7', before: initial, after: final, label: 'Ke7' },
  ]);
});

test('PGN cannot silently invent missing setup information or resurrect an absent captured pawn', () => {
  const cases = [
    { pgn: '[SetUp "1"]\n\n1. e4 *', fen: e4, next: 'e7e5' },
    { pgn: '[SetUp "no"]\n\n1. e4 *', fen: e4, next: 'e7e5' },
    {
      pgn: '[SetUp "1"]\n[FEN "4k3/8/8/4P3/8/8/8/4K3 w - d6 0 17"]\n\n17. exd6 *',
      fen: '4k3/8/3P4/8/8/8/8/4K3 b - - 0 17',
      next: 'e8d7',
    },
    {
      pgn: '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4Q3/4K3 w - - 0 1"]\n\n1. Qd2 *',
      fen: '4k3/8/8/8/8/8/3Q4/4K3 b - - 1 1',
      next: 'e8f8',
    },
  ];
  for (const { pgn, fen, next } of cases) {
    expect(chessRules.play(fen, next, pgn, [])).toBeNull();
    expect(() => chessRules.moves(fen, pgn, [])).toThrow();
    expect(() => chessGameRecord(fen, pgn, metadata)).toThrow();
  }
});

test.each([
  ['4k3/8/8/8/8/8/4Q3/4K3 w - - 0 1', 'e2e8'],
  ['4k3/8/8/8/8/8/8/R3K3 w K - 0 1', 'e1g1'],
  ['4k3/8/8/4P3/8/8/8/4K3 w - d6 0 17', 'e5d6'],
  ['4k3/8/8/3pP3/8/8/8/4K3 w - d6 99 17', 'e5d6'],
  [start.replace('0 1', '0 1junk'), 'e2e4'],
])(
  'a malformed setup cannot authorize a phantom move in %s',
  (position, action) => {
    expect(chessRules.recognizes(position)).toBe(false);
    expect(chessRules.canWin(position, 'white')).toBe(false);
    expect(chessRules.legal(position)).toEqual([]);
    expect(chessRules.play(position, action, '', [])).toBeNull();
    expect(chessBots.choose(position, 'medium', () => 0, null)).toBeNull();
  }
);

test.each([
  ['8/8/8/7k/8/8/8/K7 w - - 0 1', 'insufficient material'],
  ['4k3/8/8/8/8/R7/8/4K3 b - - 100 45', 'fifty moves'],
])(
  'a terminal draw offers no moves to either a person or a bot in %s',
  (position, reason) => {
    expect(chessPositionDraw(position)).toBe(reason);
    expect(chessRules.legal(position)).toEqual([]);
    expect(chooseChessMove(position, () => 0)).toBeNull();
  }
);

test('checkmate on the hundredth halfmove takes precedence over the clock', () => {
  const mate = present(
    chessRules.play('7k/8/5KQ1/8/8/8/8/8 w - - 99 50', 'g6g7', '', []),
    'Qg7#'
  );
  expect(mate).toMatchObject({
    reason: 'checkmate',
    winner: 'white',
    position: '7k/6Q1/5K2/8/8/8/8/8 b - - 100 50',
  });
  expect(chessPositionDraw(mate.position)).toBeNull();
});

test('invalid ply indices cannot read a different cached position', () => {
  const actions = ['e2e4', 'e7e5'];
  expect(chessRules.replay(actions, 1)).toBe(e4);
  for (const ply of [-1, 1.5, 3, NaN, Infinity])
    expect(() => chessRules.replay(actions, ply)).toThrow();
  expect(chessRules.replay(actions, 0)).toBe(start);
  expect(chessRules.replay(actions, 1)).toBe(e4);
});

test('a timeout before the first move preserves the supplied win or draw and exact setup in PGN', () => {
  for (const [turn, opponent, reason, outcome, result] of [
    ['b', 'white', 'timeout', 'white', '1-0'],
    ['w', 'black', 'timeout vs insufficient material', 'draw', '1/2-1/2'],
  ] as const) {
    const position = `4k3/8/8/8/8/8/R7/4K3 ${turn} - - 98 44`;
    expect(chessRules.canWin(position, 'white')).toBe(true);
    expect(chessRules.canWin(position, 'black')).toBe(false);
    expect(chessRules.canWin(position, opponent)).toBe(outcome !== 'draw');
    const record = chessGameRecord(position, '', {
      ...metadata,
      reason,
      outcome,
    });
    const archived = new Chess();
    archived.loadPgn(record);
    expect(archived.fen()).toBe(position);
    expect(archived.history()).toEqual([]);
    expect(archived.getHeaders()).toMatchObject({
      Result: result,
      Termination: 'time forfeit',
      SetUp: '1',
      FEN: position,
    });
  }
});

const initial = '4k3/8/8/8/8/8/R7/4K3 b - - 98 44';
const final = '8/4k3/8/8/8/8/R7/4K3 w - - 99 45';
test.each([
  '[SetUp "0"]',
  '[SetUp "no"]',
  '[SetUp "0"] [SetUp "1"]',
  '[SetUp "1"] [FEN "4k3/8/8/8/8/8/R7/4K3 b - - 99 44"]',
])(
  'archived setup tags cannot contradict or replace the original position in %s',
  (tags) => {
    const history = `${tags}\n[FEN "${initial}"]\n\n44... Ke7 *`;
    expect(() => chessRules.moves(final, history, [])).toThrow();
    expect(() => chessGameRecord(final, history, metadata)).toThrow();
    expect(chessRules.play(final, 'a2a3', history, [])).toBeNull();
  }
);
test('only the header section can define PGN setup tags', () => {
  expect(
    chessRules.moves(
      final,
      `[FEN "${initial}"]\n\n44... Ke7 {[SetUp "0"]} *`,
      []
    )
  ).toHaveLength(1);
});
