import { expect, test } from 'bun:test';
import { dealFrom, twoOfClubsSeat } from '@product/hearts-shared/hearts-hidden';
import {
  encodeHearts,
  type HeartsPosition,
  initialHearts,
} from '@product/hearts-shared/hearts-position';
import { seatToPlay } from '@product/hearts-shared/hearts-tricks';
import { legalCards } from '@product/hearts-shared/legal-play';
import {
  computeDealScores,
  lowestSeats,
} from '@product/hearts-shared/scoring';
import { sharedLine } from '../src/shared-hearts';

function deal(seed: number) {
  const hidden = dealFrom([seed, 9473, 19, 31]);
  const hands = hidden.hands.map((hand) => Array.from(hand));
  const start: HeartsPosition = {
    ...initialHearts('single'),
    phase: 'play',
    lead: twoOfClubsSeat(hidden),
  };
  return { start, hands };
}
test('every planned play belongs to the next player and yields two lowest scores', () => {
  for (const seed of [193, 324551, 67, 436534535]) {
    const { start, hands } = deal(seed);
    const result = sharedLine(encodeHearts(start), hands);
    let current = start;
    expect(result.line).toHaveLength(52);
    for (const { seat, card } of result.line) {
      const hand = hands[seat];
      if (!hand) throw Error('Missing hand');
      expect(seatToPlay(current)).toBe(seat);
      expect(legalCards(current, seat, hand)).toContain(card);
      hand.splice(hand.indexOf(card), 1);
      current = { ...current, plays: [...current.plays, card] };
    }
    expect(computeDealScores(current)).toEqual(result.scores);
    expect(lowestSeats(result.scores)).toEqual(result.winners);
    expect(result.winners).toHaveLength(2);
  }
});
test('do not plan from a stale board or overlapping hands', () => {
  const { start, hands } = deal(130);
  expect(() =>
    sharedLine(encodeHearts(initialHearts('single')), hands)
  ).toThrow('opening lead');
  const first = hands[0] ?? [];
  expect(() =>
    sharedLine(encodeHearts(start), [first, first, first, first])
  ).toThrow('one deck');
});
