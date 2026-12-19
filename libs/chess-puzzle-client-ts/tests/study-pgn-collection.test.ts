import { expect, test } from 'bun:test';
import { START } from '../src/study-lines';
import { exportVariations, importPgn } from '../src/study-pgn';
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
  const shared = {
    1: note('[%eval 0.2] [%clk 0:03:00]'),
    2: note('[%clk 0:03:00]'),
  };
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
  const output = [START, black]
    .map((position) => exportVariations(lines ?? [], { position, actions: [] }))
    .join('\n\n');
  expect(importPgn(output)).toEqual(lines);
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
