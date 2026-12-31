import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { stepHearts } from '@product/hearts-shared/hearts-actions';
import type { Card } from '@product/hearts-shared/hearts-cards';
import {
  decodeHearts,
  encodeHearts,
  type HeartsFormat,
  type HeartsPosition,
} from '@product/hearts-shared/hearts-position';
import { heartsHands } from '@product/hearts-shared/hearts-rules';
import { penaltyPointsTaken } from '@product/hearts-shared/hearts-tricks';
import { DEFAULT_HEARTS_RULES } from '@product/hearts-shared/hearts-variants';
import { takenPoints } from '@product/hearts-shared/scoring';
import type { Seat } from '@product/hearts-shared/seating';
import { SUITS_HANDS, suitsDealPlays } from './hearts-deals';
import { newTable, play } from './hearts-table';

const splitDeal: readonly (readonly Card[])[] = [
  ['2C', 'AC', '2S', '2H'],
  ['2D', '3S', '3H', 'AD'],
  ['3C', '3D', '4S', '4H'],
  ['4C', '4D', '5S', '5H'],
  ['5C', '5D', '6S', '6H'],
  ['6C', '6D', '7S', '7H'],
  ['7C', '7D', '8S', '8H'],
  ['8C', '8D', '9S', '9H'],
  ['9C', '9D', 'TS', 'TH'],
  ['TC', 'TD', 'JS', 'JH'],
  ['JC', 'JD', 'QS', 'QH'],
  ['QC', 'QD', 'KS', 'KH'],
  ['KC', 'KD', 'AS', 'AH'],
];

const splitHands = [
  '1.2.3.4',
  SUITS_HANDS.white.replace('AC', 'AD'),
  SUITS_HANDS.black.replace('AD', 'AC'),
  SUITS_HANDS.red,
  SUITS_HANDS.blue,
].join('|');

function position(format: HeartsFormat, lead: Seat = 0): HeartsPosition {
  return {
    deal: 1,
    phase: 'play',
    format,
    lead,
    scores: [0, 0, 0, 0],
    plays: [],
    last: null,
  };
}

function checkSplitDeal(format: HeartsFormat) {
  const table = newTable(splitHands, encodeHearts(position(format)));
  const costs =
    format === 'spot'
      ? [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 37, 13, 14]
      : [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 14, 1, 1];
  const taken = [0, 0, 0, 0];
  for (const [index, trick] of splitDeal.entries()) {
    for (const card of trick) {
      const current = present(decodeHearts(table.position), 'valid deal');
      expect(takenPoints(current)).toEqual(taken);
      expect(penaltyPointsTaken(current)).toEqual(taken);
      expect(play(table, card)).toBe(true);
    }
    const winner = index === 0 ? 1 : 0;
    taken[winner] =
      present(taken[winner], 'total') + present(costs[index], 'trick value');
  }
  const result = present(decodeHearts(table.position), 'deal result');
  expect(result.last).toEqual(
    format === 'spot' ? [127, 2, 0, 0] : [25, 1, 0, 0]
  );
  expect(result.scores).toEqual(taken);
  expect(result.phase).toBe(format === 'single' ? 'done' : 'pass');
  expect(table.steps.at(-1)?.winner).toEqual(
    format === 'single' ? ['red', 'blue'] : null
  );
}

test('a split Hearts deal awards only completed tricks to the highest led suit and honours tied winners', () => {
  for (const format of ['classic', 'single', 'spot'] as const)
    checkSplitDeal(format);
});

function moonBeforeLast(format: HeartsFormat, lead: Seat) {
  const suits = Object.values(SUITS_HANDS);
  const rotated = [...suits.slice(4 - lead), ...suits.slice(0, 4 - lead)];
  const table = newTable(
    ['1.2.3.4', ...rotated].join('|'),
    encodeHearts(position(format, lead))
  );
  for (const card of suitsDealPlays().slice(0, 51))
    expect(play(table, card)).toBe(true);
  return present(decodeHearts(table.position), 'last trick');
}

test('shooting the moon charges every opponent and never the shooter in all three formats', () => {
  for (const format of ['classic', 'single', 'spot'] as const) {
    for (const lead of [0, 1, 2, 3] as const) {
      const before = moonBeforeLast(format, lead);
      const total = format === 'spot' ? 129 : 26;
      const expected = [0, 1, 2, 3].map((seat) => (seat === lead ? 0 : total));
      const final = stepHearts(before, format === 'single' ? 'AH' : 'AH+deal');
      expect(final?.position.last).toEqual(expected);
      expect(final?.position.scores).toEqual(expected);
      expect(final?.winners).toEqual(format === 'single' ? [lead] : null);
    }
  }
});

test('the last heart ends a match exactly at the target and permits a new deal one point below it', () => {
  for (const [format, target, penalty] of [
    ['classic', 100, 26],
    ['spot', 500, 129],
  ] as const) {
    const last = moonBeforeLast(format, 0);
    const prior = target - penalty;
    const remainder = 4 * penalty - target;
    const before = { ...last, deal: 5, scores: [penalty, prior, 0, remainder] };
    const ended = stepHearts(before, 'AH');
    expect(ended?.position.scores).toEqual([
      penalty,
      target,
      penalty,
      penalty + remainder,
    ]);
    expect(ended?.winners).toEqual([0, 2]);
    expect(stepHearts(before, 'AH+deal')).toBeNull();
    const below = { ...before, scores: [penalty, prior - 1, 0, remainder + 1] };
    expect(stepHearts(below, 'AH')).toBeNull();
    const next = stepHearts(below, 'AH+deal');
    expect(next?.winners).toBeNull();
    expect(next?.position).toMatchObject({
      phase: 'pass',
      deal: 6,
      plays: [],
      lead: null,
      scores: [penalty, target - 1, penalty, penalty + remainder + 1],
      last: [0, penalty, penalty, penalty],
    });
  }
});

test('opening proposals respect suit, point restrictions and a hand with no safe discard', () => {
  const proposals = (plays: Card[], hand: string) =>
    heartsHands.proposals(
      encodeHearts({ ...position('classic'), plays }),
      hand
    );
  expect(proposals([], '2C3C4D')).toEqual(['2C']);
  expect(proposals(['2C'], '3C4DQS2H')).toEqual(['3C']);
  expect(proposals(['2C'], '4DQS2H')).toEqual(['4D']);
  expect(proposals(['2C'], 'QS2H')).toEqual(['QS', '2H']);
  expect(proposals(['2C', '4C', 'AC', '3C'], '2HQS9D')).toEqual(['QS', '9D']);
  expect(proposals(['2C', '4C', 'AC', '3C'], '2H5H')).toEqual(['2H', '5H']);
  expect(proposals(['2C', '4C', 'AC', '2H'], '3HQS9D')).toEqual([
    '3H',
    'QS',
    '9D',
  ]);
});

test('a rotating opening lead avoids hearts and the queen of spades when a clean card exists', () => {
  const proposals = (hand: string) =>
    heartsHands.proposals(
      encodeHearts({
        ...position('classic'),
        rules: { ...DEFAULT_HEARTS_RULES, rotateLead: true },
        plays: [],
      }),
      hand
    );
  expect(proposals('QS3D2H')).toEqual(['3D']);
  expect(proposals('QS2H')).toEqual(['QS']);
});
