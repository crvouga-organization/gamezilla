import { expect, test } from 'bun:test';
import { LIMIT, LINE_NAME_LIMIT } from '@libs/chess-study-client-ts/study-book';
import { START } from '@libs/chess-study-client-ts/study-lines';
import { COMMENT_LIMIT } from '@libs/chess-study-client-ts/study-notes';
import {
  exportStudy,
  importPgn,
  MAX_MOVES,
  PGN_LIMIT,
} from '@libs/chess-study-client-ts/study-pgn';
import { branch, note } from './study-fixture';

const blitz = [
  '\uFEFF[Event "Rated blitz game"]',
  '[Site "https://lichess.org/abcdefgh"]',
  '[Date "2025.08.01"]',
  '[White "White player"]',
  '[Black "Black player"]',
  '[Result "1-0"]',
  '[TimeControl "180+2"]',
  '[Variant "Standard"]',
  '[ECO "C60"]',
  '[Opening "Ruy Lopez: Morphy Defense"]',
  '',
  '1. e4 { [%eval 0.2] [%clk 0:03:00] } 1... e5 { [%clk 0:03:00] }',
  '2. Nf3 Nc6 3. Bb5 a6?! { Inaccuracy. } (3... Nf6 $1 { Berlin })',
  '4. Ba4 Nf6 5. O-O Be7 1-0',
].join('\r\n');

test('annotated blitz export and custom study chapter keep separate headers and notes', () => {
  const black = START.replace(' w ', ' b ').replace(/1$/, '17');
  const chapter = [
    '[Event "Study \\"B\\""]',
    '[Variant "From Position"]',
    '[FEN "' + black + '"]',
    '[SetUp "1"]',
    '[Result "*"]',
    '',
    '{Black to move} 17... d5! ; Challenge the centre',
    '18. d4 *',
  ].join('\n');
  const lines = importPgn(blitz + '\r\n\r\n' + chapter);
  const shared = { 1: note('[%eval 0.2]') };
  const opening = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5'];
  expect(lines).toEqual([
    {
      ...branch(...opening, 'a7a6', 'b5a4', 'g8f6', 'e1g1', 'f8e7'),
      notes: { ...shared, 6: note('Inaccuracy.', 6) },
    },
    {
      ...branch(...opening, 'g8f6'),
      notes: { ...shared, 6: note('Berlin', 1) },
    },
    {
      ...branch('d7d5', 'd2d4'),
      position: black,
      notes: { 1: note('Black to move\nChallenge the centre', 1) },
    },
  ]);
  const output = exportStudy(lines ?? []);
  expect(output).toContain(' *\n\n[SetUp "1"]');
  expect(output).not.toContain('lichess.org');
  expect(importPgn(output ?? '')).toEqual(lines);
});

test('the collection counts shared moves once and stops at 256 across roots', () => {
  const moves = Array<string[]>(16)
    .fill(['g1f3', 'g8f6', 'f3g1', 'f6g8'])
    .flat();
  const book = [
    ...[2, 3, 4].map((move) => ({
      ...branch(...moves),
      position: START.replace(/1$/, String(move)),
    })),
    branch(...moves.slice(0, 63)),
    branch(...moves.slice(0, 62), 'f3h4'),
  ];
  expect(importPgn(exportStudy(book) ?? '')).toEqual(book);
  expect(exportStudy([...book, branch('e2e4')])).toBeNull();
});

test('empty, unreadable or overlapping lines cannot produce a partial collection', () => {
  const first = branch('e2e4');
  const position = START.replace(/1$/, '2');
  expect(exportStudy([])).toBeNull();
  expect(exportStudy([{ ...first, result: 'retry' }])).toBeNull();
  expect(exportStudy([first, { ...first, position: 'bad' }])).toBeNull();
  expect(exportStudy([first, { ...branch('e2e5'), position }])).toBeNull();
  expect(exportStudy([first, branch('e2e4', 'c7c5')])).toBeNull();
});

test('compact unfinished games accept a self-terminating star and spaced tag pairs', () => {
  expect(importPgn('1.e4 e5*\r\n1.d4 d5 *')).toEqual([
    branch('e2e4', 'e7e5'),
    branch('d2d4', 'd7d5'),
  ]);
  expect(
    importPgn('1.d4 *\n[ Event "Second" ]\n[ Result "*" ]\n1.e4 *')
  ).toEqual([branch('d2d4'), branch('e2e4')]);
});

test('a malformed tail invalidates the whole paste even after a complete last game', () => {
  for (const tail of [
    '1.d4 d5 *\n{unfinished {[%clk 0:05:00]}',
    '[Event "Unfinished"]\n[Result "*"]\n1.d4',
    '[Result "*"]\n[Result "1-0"]\n1.d4 *',
    '[Event "Last"]\n1.d4 {comment} *\n[Result "*"]',
    '1.d4 **',
  ])
    expect(importPgn(blitz + '\r\n\r\n' + tail)).toBeNull();
});

test('opt-in names follow nested PGN variations in render order and restart per game', () => {
  const black = START.replace(' w ', ' b ').replace(/1$/, '17');
  const lines = [
    { ...branch('e2e4', 'e7e5'), lineName: 'King’s "Pawn" \\ Centre' },
    { ...branch('e2e4', 'c7c5'), lineName: 'Sicilian' },
    { ...branch('d7d5'), position: black, lineName: 'Black [17]' },
    branch('d2d4', 'd7d5'),
    { ...branch('d2d4', 'g8f6'), lineName: 'Indian {defence}' },
    { ...branch('c2c4'), lineName: 'English' },
  ];
  const output = exportStudy(lines, 'include');
  expect(output).toContain('[StudyLine1 "King’s \\"Pawn\\" \\\\ Centre"]');
  expect(output).toContain('[StudyLine3 "Indian {defence}"]');
  expect(output).toContain('[StudyLine1 "Black [17]"]');
  expect(output).toContain(
    '1. e4 (1. d4 d5 (1... Nf6)) (1. c4) 1... e5 (1... c5)'
  );
  const restored = importPgn(output ?? '');
  expect(restored).toHaveLength(lines.length);
  for (const line of lines) expect(restored).toContainEqual(line);
  expect(exportStudy(restored ?? [], 'include')).toBe(output);
  expect(exportStudy(lines)).not.toContain('StudyLine');
});

test('invalid or unmatched name tags reject the whole collection', () => {
  for (const tag of [
    '[StudyLine0 "Invalid"]',
    '[StudyLine01 "Invalid"]',
    '[StudyLineX "Invalid"]',
    '[StudyLine2 "Missing variation"]',
    '[StudyLine1 "   "]',
    '[StudyLine1 "' + 'x'.repeat(LINE_NAME_LIMIT + 1) + '"]',
    '[StudyLine1 "First"]\n[StudyLine1 "Second"]',
  ]) {
    expect(importPgn('1.e4 *\n' + tag + '\n1.d4 *')).toBeNull();
  }
});

test('all 48 games with escaped names and 256 fully annotated moves fit the transfer field', () => {
  const moves = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'e2e4', 'e7e5'];
  const full = note('x'.repeat(COMMENT_LIMIT), 250, 251, 252, 253, 254, 255);
  const book = Array.from({ length: LIMIT }, (_, i) => {
    const length =
      Math.floor(MAX_MOVES / LIMIT) + Number(i < MAX_MOVES % LIMIT);
    const actions = moves.slice(0, length);
    return {
      ...branch(...actions),
      position: START.replace(/1$/, String(5000000000000000 + i)),
      lineName: '"'.repeat(LINE_NAME_LIMIT),
      notes: Object.fromEntries(actions.map((_, ply) => [ply + 1, full])),
    };
  });
  const output = exportStudy(book, 'include');
  expect(output?.length).toBeLessThanOrEqual(PGN_LIMIT);
  expect(importPgn(output ?? '')).toEqual(book);
});
