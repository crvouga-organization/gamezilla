import { expect, test } from 'bun:test';
import { chessTurnGame } from '@product/chess-game-shared/chess-game';
import { chess960Initial } from '@product/chess-rules-shared/chess960-position';
import { chessPresentation } from '../src/chess-game-presentation';

const { rules } = chessTurnGame;
const standard = rules.initial();
const [option] = chessPresentation.frame.options;

function configured(choice: string, seed = 'game:1') {
  const position = rules.configuration?.apply(standard, choice, seed);
  if (!position) throw new Error(`${choice} was refused`);
  return position;
}

test('the rules option offers exactly what the rules accept, and reads each choice back', () => {
  if (option?.kind !== 'choice') throw new Error('Missing the rules option');
  expect(option.options.map(({ value }) => value)).toEqual([
    'standard',
    'chess960',
  ]);
  expect(option.default).toBe(option.read(standard));
  for (const { value } of option.options)
    expect(option.read(configured(option.encode(value)))).toBe(value);
  const summaries = option.options.map(({ value }) => option.summary?.(value));
  expect(new Set(summaries).size).toBe(2);
});

test('only a Chess960 game is named, in play and in the history, from its first move to its last', () => {
  const start = configured('chess960');
  const opening = rules.legal(start)[0];
  if (opening === undefined) throw new Error('Missing a first move');
  const played = rules.play(start, opening, '', []);
  if (played === null) throw new Error('The first move was refused');
  for (const position of [start, played.position]) {
    expect(chessPresentation.frame.variant?.(position)).toBe('Chess960');
    expect(chessPresentation.historyVariant?.(position)).toBe('Chess960');
  }
  expect(chessPresentation.frame.variant?.(standard)).toBeUndefined();
  expect(chessPresentation.historyVariant?.(standard)).toBeUndefined();
});

test('a Chess960 player is reminded how to castle', () => {
  const reminder = chessPresentation.ruleReminder?.(configured('chess960'));
  expect(reminder).toContain('onto your rook');
  expect(chessPresentation.ruleReminder?.(standard)).not.toBe(reminder);
});

test('the history never compares a Chess960 position with a standard one', () => {
  const key = chessPresentation.historyPositionKey;
  const usualRow = chess960Initial(518);
  expect(usualRow.split(' ')[0]).toBe(standard.split(' ')[0]);
  expect(key?.(usualRow)).toBeDefined();
  expect(key?.(usualRow)).not.toBe(key?.(standard));
});
