import { describe, expect, test } from 'bun:test';
import { isBook } from '@libs/chess-study-client-ts/study-book';
import { START, tactics, trace } from '@libs/chess-study-client-ts/study-lines';
import { COMMENT_LIMIT } from '@libs/chess-study-client-ts/study-notes';
import {
  exportLine,
  exportVariations,
  importPgn,
  MAX_MOVES,
  PGN_LIMIT,
} from '@libs/chess-study-client-ts/study-pgn';
import { moveLabel } from '../src/study-annotation';
import { branch, compactGame, note } from './study-fixture';

describe('study PGN notation', () => {
  test('SAN, custom starts, black numbering, checks and promotions round trip', () => {
    for (const { position, actions } of [
      branch('e2e4', 'c7c5'),
      ...tactics(),
    ]) {
      const pgn = exportLine(position, trace(position, actions));
      expect(importPgn(pgn ?? '')).toEqual([
        { position, actions, result: 'branch' },
      ]);
    }
  });
  test('annotated games with clocks, spaced glyphs and numbered alternatives preserve every path', () => {
    const lines = importPgn(`[Event "Study"]
[Variant "Standard"]
[Result "*"]

1. e4 !? { [%eval 0.28] [%clk 0:05:00] (ignored) } 1 ... c5 $1
(1...e5 { [%clk 0:04:59] } 2. Nf3 ! (2. Bc4?! { [%cal Gc4f7] }))
2. Nf3 ; ignore the remaining line: 2... Qh4
2... d6 *`);
    const first = note('[%eval 0.28] (ignored)', 5);
    const expected = [
      {
        ...branch('e2e4', 'c7c5', 'g1f3', 'd7d6'),
        notes: {
          1: first,
          2: note('', 1),
          3: note('ignore the remaining line: 2... Qh4'),
        },
      },
      {
        ...branch('e2e4', 'e7e5', 'g1f3'),
        notes: { 1: first, 3: note('', 1) },
      },
      {
        ...branch('e2e4', 'e7e5', 'f1c4'),
        notes: { 1: first, 3: { ...note('', 6), marks: ['Gc4f7'] } },
      },
    ];
    expect(lines).toEqual(expected);
    const output = exportVariations(lines ?? [], branch());
    expect(importPgn(output ?? '')).toEqual(expected);
  });
  test('only standard chess rules can be represented in the study book', () => {
    const position = START.replace(' w ', ' b ').replace(/1$/, '24');
    const fromPosition = `[Variant "From Position"]\n[SetUp "1"]\n[FEN "${position}"]\n\n24...Nf6 *`;
    expect(importPgn(fromPosition)).toEqual([{ ...branch('g8f6'), position }]);
    for (const variant of ['Antichess', 'Crazyhouse', 'Chess960']) {
      expect(importPgn(`[Variant "${variant}"]\n\n1.e4 e5 *`)).toBeNull();
    }
  });
});

describe('timed PGN imports', () => {
  test('a timed replay starting with Black accepts chess.js numbering and retains comments', () => {
    const position = START.replace(' w ', ' b ').replace(/1$/, '24');
    const pgn = [
      '[SetUp "1"]',
      '[FEN "' + position + '"]',
      '[Result "1/2-1/2"]',
      '',
      '{Opening} 24. ... Nf6 {Develop [%clk 0:00:59.800] [%emt 0:00:00.200]}',
      '25. Nf3 {Reply} 1/2-1/2',
    ].join('\n');
    const expected = {
      ...branch('g8f6', 'g1f3'),
      position,
      notes: { 1: note('Opening\nDevelop'), 2: note('Reply') },
    };
    expect(importPgn(pgn)).toEqual([expected]);
    expect(importPgn(pgn.replace('24. ...', '23. ...'))).toBeNull();
    expect(importPgn(pgn.replace('24. ...', '24....'))).toBeNull();
    expect(importPgn('1. ... e4 *')).toBeNull();
  });
  test('clocks do not use the comment budget or erase text resembling tags', () => {
    const prose = 'x'.repeat(COMMENT_LIMIT);
    const pgn = [
      '1.e4! {' + prose + ' [%clk 1:59:59.000] [%emt 0:00:00.000]}',
      'e5 ; [%emt 0:01:10.5] Keep [%clk 0:67:00] and [%emt later]',
      '2.Nf3 {[%clk 0:05:00]} {[%emt 0:00:01]} *',
    ].join('\n');
    expect(importPgn(pgn)).toEqual([
      {
        ...branch('e2e4', 'e7e5', 'g1f3'),
        notes: {
          1: note(prose, 1),
          2: note('Keep [%clk 0:67:00] and [%emt later]'),
        },
      },
    ]);
  });
});

describe('PGN validation', () => {
  test('rejects malformed or illegal branches as a whole', () => {
    for (const source of [
      '',
      '1. e4 e4',
      '1. --',
      '1. e2e4',
      '1.e4 e5 (1...c6 2.e5 Qh4)',
      '1.e4 ()',
      '1.e4 (1.d4',
      '1.e4 )',
      '1.e4 {oops',
      '1.e4 {nested {comment}}',
      '1.e4 ; } 1...e5',
      '1.e4 ' + '$1 '.repeat(7),
      '1.e4 {' + 'a'.repeat(COMMENT_LIMIT + 1) + '}',
      '1.e4 {' + 'a'.repeat(COMMENT_LIMIT) + '} {more}',
      '1.e4 * 1.d4',
      '1.e4 3...e5',
      '1.e4 3 ... e5',
      '1.e4 1 .. e5',
      '1. ! e4',
      '1.e4 (?! 1.d4)',
      '1.e4 (1.d4 $256)',
      '1.e4 $9999999',
      '1.e4 (1.d4 { [%clk 0:01:01] ) *',
      '1.e4 e5 (1...c5 2. Nf3 ?? 3...d6) *',
      '[Result "1-0"] 1.e4 e5 0-1',
      '1.e4 1-0 (1.d4) *',
      '[SetUp "1"] 1.e4',
      '[FEN "bad"] 1.e4',
      '1.e4#',
      '1.e4 ' + ' '.repeat(PGN_LIMIT),
      'Nf3 Nf6 Ng1 Ng8 '.repeat(MAX_MOVES / 4) + 'Nf3',
    ]) {
      expect(importPgn(source)).toBeNull();
    }
  });
});

describe('saved variation export', () => {
  test('nested and sibling lines share prefixes and retain the selected line as main', () => {
    const book = [
      branch('e2e4', 'e7e5', 'g1f3'),
      branch('d2d4', 'g8f6'),
      branch('d2d4', 'd7d5'),
      branch('c2c4'),
      branch('e2e4', 'c7c5', 'g1f3'),
      branch('e2e4', 'c7c5', 'd2d4'),
      branch('e2e4', 'e7e6'),
    ];
    const text = exportVariations(book, branch('e2e4', 'c7c5', 'g1f3'));
    expect(text).toContain(
      '1. e4 (1. d4 Nf6 (1... d5)) (1. c4) 1... c5 (1... e5 2. Nf3) (1... e6) 2. Nf3 (2. d4) *'
    );
    const restored = importPgn(text ?? '');
    expect(restored?.[0]).toEqual(book[4]);
    expect(restored).toHaveLength(book.length);
    for (const line of book) expect(restored).toContainEqual(line);
    expect(exportVariations(restored ?? [], branch())).toBe(text);
    expect(book[0]).toEqual(branch('e2e4', 'e7e5', 'g1f3'));
  });

  test('black starts preserve FEN and numbering and omit other games and drill answers', () => {
    const position = START.replace(' w ', ' b ').replace(/1$/, '24');
    const first = { ...branch('g8f6', 'd2d4'), position };
    const other = { ...branch('e7e5', 'g1f3'), position };
    const text = exportVariations(
      [
        first,
        other,
        branch('e2e4'),
        { ...branch('d7d5'), position, result: 'solved' },
        { ...branch('c7c5'), position, result: 'retry' },
      ],
      first
    );
    expect(text).toContain('24... Nf6 (24... e5 25. Nf3) 25. d4 *');
    expect(importPgn(text ?? '')).toEqual([first, other]);
  });

  test('illegal or oversized books never produce partial PGN', () => {
    const main = branch('e2e4');
    expect(exportVariations([main, branch('e2e4', 'e2e3')], main)).toBeNull();
    expect(exportVariations([], main)).toBeNull();
    const repeat = Array<string[]>(15)
      .fill(['g1f3', 'g8f6', 'f3g1', 'f6g8'])
      .flat();
    const book = ['a2a3', 'b2b3', 'c2c3', 'd2d3', 'e2e3'].map((action) =>
      branch(action, 'a7a6', ...repeat)
    );
    expect(exportVariations(book, branch())).toBeNull();
    const allowed = book.slice(0, 4);
    expect(importPgn(exportVariations(allowed, branch()) ?? '')).toEqual(
      allowed
    );
  });
});

test('move notes are bounded and only belong to saved analysis moves', () => {
  const entry = branch('e2e4');
  const valid = { 1: note('a'.repeat(COMMENT_LIMIT), 0, 255) };
  expect(isBook([{ ...entry, notes: valid }])).toBe(true);
  expect(isBook([{ ...entry, result: 'retry', notes: valid }])).toBe(false);
  for (const notes of [
    null,
    [],
    { 0: note('bad') },
    { 2: note('bad') },
    { 1: note('} injected') },
    { 1: note('a'.repeat(COMMENT_LIMIT + 1)) },
    { 1: note('', 256) },
    { 1: 'bad' },
  ])
    expect(isBook([{ ...entry, notes }])).toBe(false);
});

test('repeated positions keep distinct comments and multiple glyphs on the right move', () => {
  const pgn =
    '1.Nf3! $14 {Develop} {Watch e5 [%clk 0:02:00]} Nf6 2.Ng1 Ng8 3.Nf3? {Again? [%clk 0:01:44] [%emt 0:00:01.500]} * ; end';
  const expected = {
    ...branch('g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3'),
    notes: { 1: note('Develop\nWatch e5', 1, 14), 5: note('Again?', 2) },
  };
  expect(importPgn(pgn ?? '')).toEqual([expected]);
  const moves = trace(START, expected.actions);
  const line = exportLine(START, moves, expected.notes);
  expect(importPgn(line ?? '')).toEqual([expected]);
  expect(exportVariations([expected], expected)).toBe(line);
});

test('one annotated line can use the whole move budget without truncating its tail', () => {
  const line = 'Nf3 Nf6 Ng1 Ng8 '.repeat(MAX_MOVES / 4).trimEnd();
  const input = importPgn(line + ' $14 {Last ply} *');
  const entry = input?.[0];
  if (!entry) throw new Error('Missing full-length line');
  expect(entry.actions).toHaveLength(MAX_MOVES);
  expect(entry.notes?.[MAX_MOVES]).toEqual(note('Last ply', 14));
  const pgn = exportVariations([entry], entry);
  expect(importPgn(pgn ?? '')).toEqual(input);
  expect(importPgn(line + ' Nf3 *')).toBeNull();
});

test('a full tree of 256 annotated moves fits the field and round trips intact', () => {
  const repeated = Array<string[]>(15)
    .fill(['g1f3', 'g8f6', 'f3g1', 'f6g8'])
    .flat();
  const notes = Object.fromEntries(
    Array.from({ length: 64 }, (_, i) => [
      i + 1,
      note('x'.repeat(COMMENT_LIMIT), 250, 251, 252, 253, 254, 255),
    ])
  );
  const lines = ['a2a3', 'b2b3', 'c2c3', 'd2d3'].map((action) => ({
    ...branch(action, 'a7a6', ...repeated, 'g1f3', 'g8f6'),
    notes,
  }));
  const first = lines[0];
  if (!first) throw new Error('Missing main line');
  const tree = exportVariations(lines, first);
  expect(tree?.length).toBeLessThanOrEqual(PGN_LIMIT);
  expect(importPgn(tree ?? '')).toEqual(lines);
  expect(exportVariations([...lines, branch('e2e4')], first)).toBeNull();
  expect(
    exportVariations([{ ...first, notes: { 1: note('} 1... d5') } }], first)
  ).toBeNull();
});

test('current line shares only annotations through the selected ply of a custom black start', () => {
  const position = '4k3/8/8/8/3pP3/8/8/4K3 b - e3 0 42';
  const actions = ['d4e3', 'e1e2'];
  const moves = trace(position, actions);
  expect(moves.map((move) => move.san)).toEqual(['dxe3', 'Ke2']);
  const notes = {
    1: note('En passant\nOpen the file', 1, 14),
    2: note('Blockade'),
  };
  const single = exportLine(position, moves.slice(0, 1), notes);
  expect(single).toContain('42... dxe3 $1 $14');
  expect(importPgn(single ?? '')).toEqual([
    { ...branch('d4e3'), position, notes: { 1: notes[1] } },
  ]);
  const all = exportLine(position, moves, notes);
  expect(importPgn(all ?? '')).toEqual([
    { ...branch(...actions), position, notes },
  ]);
});

test('a compact custom game round trips after move numbers expand it past 16 KiB', () => {
  const { position, source } = compactGame();
  expect(source.length).toBeLessThan(16384);
  const line = importPgn(source)?.[0];
  if (!line) throw new Error('Expected compact game to import');
  expect(line.actions).toHaveLength(64);
  const moves = trace(position, line.actions);
  const exported = exportLine(position, moves, line.notes);
  expect(exported?.length).toBeGreaterThan(16384);
  expect(exported).toBe(exportVariations([line], line));
  expect(importPgn(exported ?? '')).toEqual([line]);
  expect(
    importPgn(exportLine(position, moves.slice(0, 1), line.notes) ?? '')?.[0]
      ?.notes?.[1]
  ).toEqual(line.notes?.[1]);
});

test('current-line export refuses inconsistent FEN and unsupported move annotations', () => {
  const inconsistent = START.replace('KQkq -', 'KQkq e6');
  const moves = trace(inconsistent, ['e2e4']);
  expect(moves).toHaveLength(1);
  expect(exportLine(inconsistent, moves)).toBeNull();
  expect(
    exportLine(START, trace(START, ['e2e4']), { 1: note('} 1... e5') })
  ).toBeNull();
});

test('custom move numbers stay exact on the board and in both export modes', () => {
  const position = START.replace(' w ', ' b ').replace(
    /1$/,
    '5000000000000000'
  );
  const actions = ['g8f6', 'g1f3'];
  const expected = { ...branch(...actions), position };
  const single = exportLine(position, trace(position, actions));
  expect(moveLabel(position, 0, 'Nf6')).toBe('5000000000000000... Nf6');
  expect(moveLabel(position, 1, 'Nf3')).toBe('5000000000000001. Nf3');
  expect(single).toContain('5000000000000000... Nf6 5000000000000001. Nf3');
  expect(single).toBe(exportVariations([expected], expected));
  expect(importPgn(single ?? '')).toEqual([expected]);
  const unsafe = START.replace(/1$/, '9007199254740993');
  expect(importPgn('[FEN "' + unsafe + '"]\n\ne4 *')).toBeNull();
});

test('custom FEN counters with leading zeros export in canonical form', () => {
  const position = START.replace(/1$/, '023');
  const single = exportLine(position, trace(position, ['e2e4']));
  expect(single).toContain('23. e4');
  expect(importPgn(single ?? '')).toEqual([
    { ...branch('e2e4'), position: START.replace(/1$/, '23') },
  ]);
});
