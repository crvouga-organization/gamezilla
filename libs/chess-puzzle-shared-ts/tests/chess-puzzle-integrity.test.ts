import { expect, test } from 'bun:test';
import { ChessPuzzleAttr } from '@libs/chess-puzzle-shared-ts/chess-puzzle-entities';
import { chessPuzzles } from '@libs/chess-puzzle-shared-ts/chess-puzzles';
import {
  lichessPuzzleSource,
  validateLichessPuzzleRow,
} from '@libs/chess-puzzle-shared-ts/puzzle-records';
import { chessRules } from '@libs/chess-rules-shared-ts/chess-rules';

import { present } from '@pkgs/assert-root-shared-ts/present';

const entry = {
  PuzzleId: 'castle',
  FEN: '4k3/2p5/8/8/8/8/8/R3K2R b KQ - 0 1',
  Moves: 'c7c6 e1g1',
  Rating: '1510',
  RatingDeviation: '70',
  Popularity: '-15',
  NbPlays: '500',
  Themes: 'castling',
  OpeningTags: '',
  GameUrl: '',
};
const record = present(
  lichessPuzzleSource.read(entry),
  'legal castling lesson'
).record;

test('catalogue line slots must each correspond to one playable action', () => {
  for (const line of [
    ['c7c6 e1g1'],
    ['c7c6', '', 'e1g1'],
    ['c7c6', 'e1g1', ' '],
    ['c7c6', 'e1g1 c6c5', 'g1h1'],
  ]) {
    expect(chessPuzzles.content.validate({ ...record, line }).ok).toBe(false);
  }
  expect(chessPuzzles.content.validate(record)).toEqual({ ok: true });
});

test('castling input aliases agree on catalogue identity, marked landing and replay', () => {
  const key = present(chessPuzzles.content.positionKey, 'position key');
  const canonical = key(record);
  const after = '4k3/8/2p5/8/8/8/8/R3K2R w KQ - 0 2';
  for (const action of ['e1g1', 'e1h1', 'E1H1']) {
    const line = ['C7C6', action];
    const candidate = {
      ...record,
      line,
      position: record.position.replace(' b ', '  b  '),
    };
    expect(chessPuzzles.content.validate(candidate)).toEqual({ ok: true });
    expect(key(candidate)).toBe(canonical);
    expect(chessPuzzles.marks(after, action)).toEqual({ from: 'e1', to: 'g1' });
    const uci = present(chessPuzzles.judge?.canonical, 'canonical')(
      after,
      action
    );
    expect(chessRules.play(after, uci, '', [])?.position).toBe(
      '4k3/8/2p5/8/8/8/8/R4RK1 b - - 1 2'
    );
  }
  expect(key({ ...record, line: ['c7c6', 'e1a1'] })).not.toBe(canonical);
  expect(chessPuzzles.marks(after, 'e1a1')).toEqual({ from: 'e1', to: 'c1' });
  expect(chessPuzzles.marks(after, 'e1e1')).toBeNull();
  expect(chessPuzzles.isCell('i1')).toBe(false);
  expect(chessPuzzles.isCell('h8')).toBe(true);
});

test('a solution cannot start from an illegal check or continue beyond a drawn position', () => {
  for (const [FEN, Moves] of [
    ['4k3/8/8/8/8/8/8/4R2K w - - 0 1', 'e1a1 e8d8'],
    ['8/8/8/8/8/8/4k3/4K2R w - - 0 1', 'e1d1 e2e3'],
    ['4k3/8/8/8/8/8/8/4K3 w - - 0 1', 'e1d1 e8d8'],
    ['4k3/8/8/8/8/8/8/4K2R w - - 99 1', 'h1h2 e8d8'],
    ['4k3/8/8/8/8/8/8/4K2R w - - 100 1', 'h1h2 e8d8'],
    ['4k3/8/8/8/8/8/8/4K2R w - - 0 9007199254740993', 'h1h2 e8d8'],
    [
      '4k3/8/8/8/8/8/8/4K2R w - - 0 1',
      'h1h2 e8d8 h2h1 d8e8 h1h2 e8d8 h2h1 d8e8 h1h2 e8d8',
    ],
  ] as const)
    expect(lichessPuzzleSource.read({ ...entry, FEN, Moves })).toBeNull();
  const evasion = {
    ...entry,
    FEN: '4k3/8/8/8/8/8/8/4R2K b - - 0 1',
    Moves: 'e8d8 e1a1',
  };
  expect(lichessPuzzleSource.read(evasion)).not.toBeNull();
});

test('rating and play counts cannot round silently or become nonfinite during import', () => {
  for (const field of ['Rating', 'RatingDeviation', 'NbPlays', 'Popularity']) {
    for (const invalid of [
      '9007199254740993',
      '9'.repeat(310),
      '2.5',
      '3e2',
      '5 votes',
    ]) {
      expect(
        validateLichessPuzzleRow({ ...entry, [field]: invalid })
      ).toMatchObject({ ok: false, reason: 'invalidNumber' });
    }
  }
  for (const Popularity of ['-100', '100'])
    expect(
      lichessPuzzleSource.read({ ...entry, Popularity })?.record.popularity
    ).toBe(Number(Popularity));
  for (const Popularity of ['-101', '101'])
    expect(lichessPuzzleSource.read({ ...entry, Popularity })).toBeNull();
});

test('persisted puzzle attributes accept complete integers only and normalize labels', () => {
  for (const tag of [
    ChessPuzzleAttr.rating,
    ChessPuzzleAttr.ratingDeviation,
    ChessPuzzleAttr.nbPlays,
  ]) {
    for (const invalid of [
      '3.8',
      '90x',
      '1e5',
      -1,
      NaN,
      Infinity,
      '9007199254740993',
    ])
      expect(tag.parse(invalid)).toBe(0);
    expect(tag.parse(' 1050 ')).toBe(1050);
    expect(tag.parse(82)).toBe(82);
  }
  expect(ChessPuzzleAttr.popularity.parse('-60')).toBe(-60);
  for (const invalid of ['-22x', 2.4, 101, -101, ''])
    expect(ChessPuzzleAttr.popularity.parse(invalid)).toBe(0);
  expect(ChessPuzzleAttr.themes.parse([' mate ', 'fork', 'mate', 0])).toEqual([
    'fork',
    'mate',
  ]);
  expect(ChessPuzzleAttr.openingTags.parse('B A B')).toEqual(['A', 'B']);
  expect(ChessPuzzleAttr.openingTags.parse(null)).toEqual([]);
  expect(ChessPuzzleAttr.id.parse({})).toBe('');
  expect(ChessPuzzleAttr.fen.parse(entry.FEN)).toBe(entry.FEN);
  expect(ChessPuzzleAttr.moves.parse(entry.Moves)).toBe(entry.Moves);
  expect(ChessPuzzleAttr.gameUrl.parse('   ')).toBeNull();
  expect(ChessPuzzleAttr.gameUrl.parse(false)).toBeNull();
  expect(ChessPuzzleAttr.gameUrl.parse(' https://lichess.org/game ')).toBe(
    'https://lichess.org/game'
  );
});

test('raw catalogue positions must be playable as supplied while CSV import trims surrounding space', () => {
  const position = ' ' + entry.FEN + ' ';
  expect(chessRules.recognizes(position)).toBe(false);
  expect(chessPuzzles.content.validate({ ...record, position })).toMatchObject({
    ok: false,
    reason: 'invalidFen',
  });
  expect(lichessPuzzleSource.read({ ...entry, FEN: position })?.record).toEqual(
    record
  );
});

test('a side needs a missing pawn for every promoted piece above its initial material', () => {
  for (const [FEN, Moves] of [
    ['4k3/8/8/8/8/P7/PPPPPPPP/4K3 w - - 0 21', 'a3a4 e8d8'],
    ['4k3/pppppppp/p7/8/8/8/8/4K3 b - - 0 21', 'a6a5 e1d1'],
    ['4k3/8/8/8/8/8/PPPPPPPP/1Q1QK3 w - - 0 30', 'a2a3 e8e7'],
    ['4k3/8/8/8/8/8/PPPPPPPP/1B1BK3 w - - 0 30', 'a2a3 e8e7'],
  ] as const)
    expect(validateLichessPuzzleRow({ ...entry, FEN, Moves })).toMatchObject({
      ok: false,
      reason: 'invalidFen',
    });
  for (const FEN of [
    '4k3/8/8/8/8/8/PPPPPPP1/1Q1QK3 w - - 0 30',
    '4k3/8/8/8/8/8/PPPPPPPP/1BB1K3 w - - 0 30',
  ]) {
    expect(
      validateLichessPuzzleRow({ ...entry, FEN, Moves: 'a2a3 e8e7' }).ok
    ).toBe(true);
  }
});

test('an en passant target means the previous pawn push reset the clock', () => {
  const afterPush = {
    ...entry,
    FEN: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 51',
    Moves: 'e5d6 e8d8',
  };
  expect(validateLichessPuzzleRow(afterPush).ok).toBe(true);
  expect(
    validateLichessPuzzleRow({
      ...afterPush,
      FEN: afterPush.FEN.replace(' 0 51', ' 98 51'),
    })
  ).toMatchObject({ ok: false, reason: 'invalidFen' });
});

test('the fullmove counter must stay exact throughout the complete solution', () => {
  const base = '4k3/8/8/8/8/8/8/4K2R w - - 0 ';
  const Moves = 'h1h2 e8d8 h2h3 d8d7';
  expect(
    validateLichessPuzzleRow({
      ...entry,
      FEN: base + '9007199254740989',
      Moves,
    }).ok
  ).toBe(true);
  for (const n of ['9007199254740990', '9007199254740991']) {
    expect(
      validateLichessPuzzleRow({ ...entry, FEN: base + n, Moves })
    ).toMatchObject({ ok: false, reason: 'invalidFen' });
  }
});

test('a draw on the solver’s last ply ends the puzzle and blocks further play', () => {
  const FEN = '4k3/8/8/8/8/8/8/4K2R w - - 98 51';
  expect(
    validateLichessPuzzleRow({ ...entry, FEN, Moves: 'h1h2 e8d8' }).ok
  ).toBe(true);
  const setup = present(chessRules.play(FEN, 'h1h2', '', []), 'setup');
  const end = present(chessRules.play(setup.position, 'e8d8', '', []), 'reply');
  expect(end).toMatchObject({ winner: 'draw', reason: 'fifty moves' });
  expect(chessRules.play(end.position, 'h2h3', '', [])).toBeNull();
  expect(
    validateLichessPuzzleRow({ ...entry, FEN, Moves: 'h1h2 e8d8 h2h3 d8d7' })
  ).toMatchObject({ ok: false, reason: 'illegalMove' });
});

test('either castling spelling preserves a legal move order swap for both sides and both wings', () => {
  const key = present(chessPuzzles.content.positionKey, 'key');
  const canonical = present(chessPuzzles.judge?.canonical, 'canonical');
  for (const [position, setup, first, reply, castle, alias] of [
    [
      '4k3/2p5/8/8/8/8/P7/4K2R b K - 0 1',
      'c7c6',
      'a2a3',
      'c6c5',
      'e1g1',
      'e1h1',
    ],
    [
      '4k3/2p5/8/8/8/8/7P/R3K3 b Q - 0 1',
      'c7c6',
      'h2h3',
      'c6c5',
      'e1c1',
      'e1a1',
    ],
    [
      '4k2r/p7/8/8/8/8/2P5/4K3 w k - 0 1',
      'c2c3',
      'a7a6',
      'c3c4',
      'e8g8',
      'e8h8',
    ],
    [
      'r3k3/7p/8/8/8/8/2P5/4K3 w q - 0 1',
      'c2c3',
      'h7h6',
      'c3c4',
      'e8c8',
      'e8a8',
    ],
  ] as const) {
    const candidate = {
      ...record,
      position,
      line: [setup, first, reply, castle],
    };
    const swapped = { ...candidate, line: [setup, alias, reply, first] };
    const alternate = {
      ...candidate,
      line: [setup, first, reply, alias.toUpperCase()],
    };
    for (const puzzle of [candidate, swapped, alternate])
      expect(chessPuzzles.content.validate(puzzle)).toEqual({ ok: true });
    expect(key(alternate)).toBe(key(candidate));
    const board = present(
      chessRules.play(position, setup, '', []),
      'setup'
    ).position;
    expect(canonical(board, alias)).toBe(castle);
    expect(chessPuzzles.marks(board, alias)).toEqual(
      chessPuzzles.marks(board, castle)
    );
  }
});
