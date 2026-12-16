import { beforeAll, expect, test } from 'bun:test';
import { parseProposal } from '@libs/word-tiles-shared-ts/word-tiles-action';
import {
  chooseWordTilesProposal,
  leavePenalty,
} from '@libs/word-tiles-shared-ts/word-tiles-bot';
import { DEFAULT_LEXICON_KEY } from '@libs/word-tiles-shared-ts/word-tiles-lexicon';
import { evaluatePlacement } from '@libs/word-tiles-shared-ts/word-tiles-placement';
import {
  EMPTY_BOARD,
  newPosition,
} from '@libs/word-tiles-shared-ts/word-tiles-position';
import { tileOf } from '@libs/word-tiles-shared-ts/word-tiles-tiles';
import { boardWith, idsOf, lexicon } from './word-tiles-fixtures';

beforeAll(async () => {
  await lexicon();
});

function placeScore(
  board: string,
  proposal: string | null,
  expectedPlacedCount?: number
): number {
  if (proposal === null) throw new Error('expected a proposal');
  const parsed = parseProposal(proposal);
  if (parsed === null || parsed.kind !== 'place')
    throw new Error(`expected a placement proposal, got ${proposal}`);
  if (expectedPlacedCount !== undefined)
    expect(parsed.tiles).toHaveLength(expectedPlacedCount);
  const placed = parsed.tiles.map((t) => ({
    cell: t.cell,
    letter: t.assigned ?? tileOf(t.tile)?.symbol ?? '',
    blank: t.assigned !== null,
  }));
  const evaluation = evaluatePlacement(board, placed);
  if (!evaluation.ok) throw new Error(evaluation.refusal);
  return evaluation.score.total;
}

test('easy bot with 1 blank finds and plays strong words or bingos instead of passing', async () => {
  const words = await lexicon();
  const board = boardWith([
    ['d8', 'across', 'QUOTED'],
    ['g5', 'down', 'BRAT'],
  ]);
  const rack = idsOf('RETAIN?', new Set());
  const position = { ...newPosition(2, DEFAULT_LEXICON_KEY), board };
  const proposal = chooseWordTilesProposal({
    position,
    hand: rack.join(','),
    lexicon: words,
    difficulty: 'easy',
    random: () => 0.5,
  });
  expect(proposal).not.toBe('pass');
  expect(placeScore(board, proposal)).toBeGreaterThanOrEqual(50);
});

test('medium bot with 2 blanks finds and plays bingos instead of passing', async () => {
  const words = await lexicon();
  const board = boardWith([
    ['d8', 'across', 'QUOTED'],
    ['g5', 'down', 'BRAT'],
  ]);
  const rack = idsOf('RETAI??', new Set());
  const position = { ...newPosition(2, DEFAULT_LEXICON_KEY), board };
  const proposal = chooseWordTilesProposal({
    position,
    hand: rack.join(','),
    lexicon: words,
    difficulty: 'medium',
    random: () => 0.5,
  });
  expect(proposal).not.toBe('pass');
  expect(placeScore(board, proposal, 7)).toBeGreaterThanOrEqual(55);
});

test('leavePenalty treats blank as a strong positive bonus and penalizes uncoupled Q', () => {
  const oneBlank = leavePenalty(idsOf('?', new Set()));
  const oneConsonant = leavePenalty(idsOf('R', new Set()));
  const qWithoutU = leavePenalty(idsOf('Q', new Set()));
  const qWithU = leavePenalty(idsOf('QU', new Set()));
  expect(oneBlank).toBeLessThan(-10);
  expect(oneBlank).toBeLessThan(oneConsonant);
  expect(qWithoutU).toBeGreaterThan(qWithU);
});

test('hard bot exchanges an unplayable vowel-flooded rack when moves are poor and bag is healthy', async () => {
  const words = await lexicon();
  const rack = idsOf('UUUIIII', new Set());
  const position = {
    ...newPosition(2, DEFAULT_LEXICON_KEY),
    board: EMPTY_BOARD,
    bag: 30,
  };
  const proposal = chooseWordTilesProposal({
    position,
    hand: rack.join(','),
    lexicon: words,
    difficulty: 'hard',
    random: () => 0.5,
  });
  const parsed = proposal === null ? null : parseProposal(proposal);
  expect(parsed?.kind).toBe('exchange');
});

test('hard bot empties its rack cleanly in endgame when bag is empty', async () => {
  const words = await lexicon();
  const board = boardWith([['g8', 'across', 'CAT']]);
  const rack = idsOf('S', new Set());
  const position = { ...newPosition(2, DEFAULT_LEXICON_KEY), board, bag: 0 };
  const proposal = chooseWordTilesProposal({
    position,
    hand: rack.join(','),
    lexicon: words,
    difficulty: 'hard',
    random: () => 0.5,
  });
  expect(placeScore(board, proposal, 1)).toBeGreaterThan(0);
});
