import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { parseCards } from '@product/hearts-shared/hearts-cards';
import { practiceEnding } from '@product/hearts-shared/hearts-ending';
import type { HeartsPosition } from '@product/hearts-shared/hearts-position';
import { playedBy, seatToPlay } from '@product/hearts-shared/hearts-tricks';
import { DEFAULT_HEARTS_RULES } from '@product/hearts-shared/hearts-variants';
import { legalCards } from '@product/hearts-shared/legal-play';
import { dealScores, takenPoints } from '@product/hearts-shared/scoring';
import { SEATS, type Seat, seatAfter } from '@product/hearts-shared/seating';

const start =
  '2CAC3C4CKC5C6C7CQC8C9CTCJC2D3D4DAD5D6D7DKD8D9DTDQDJD2S3SAS4S5S6SKS7S8S9SQSTSJS2H';
const moon = 'AH3H4H5HTH6H7H8HKH9HQHJH';

function recorded(
  cards: string,
  format: 'classic' | 'spot' = 'classic',
  lead: Seat = 0
) {
  const deal: HeartsPosition = {
    phase: 'done',
    format,
    deal: 2,
    lead,
    plays: present(parseCards(cards), 'a complete deck'),
    last: null,
    scores: [0, 0, 0, 0],
  };
  const last = dealScores(takenPoints(deal), format);
  return { ...deal, last, scores: last.map((score) => score + 5) };
}

for (const format of ['classic', 'spot'] as const) {
  test(`${format} scores a moon and the legal alternative from every seat`, () => {
    for (const lead of SEATS) {
      const deal = recorded(start + moon, format, lead);
      const ending = present(practiceEnding(deal), 'two choices');
      expect(ending.seat).toBe(lead);
      expect(ending.position.scores).toEqual([5, 5, 5, 5]);
      expect(ending.position.plays).toHaveLength(47);
      expect(ending.hand).toEqual(['8H', 'JH']);
      expect(ending.actual.card).toBe('8H');
      expect(ending.actual.score).toBe(format === 'spot' ? 129 : 26);
      expect(ending.actual.shooter).toBe(seatAfter(lead, 1));
      expect(ending.best.card).toBe('JH');
      expect(ending.best.score).toBe(format === 'spot' ? 34 : 4);
      expect(ending.best.shooter).toBeUndefined();
      expect(ending.best.lastCards).toEqual(['8H', 'KH', '9H', 'QH']);
      for (const option of ending.choices) {
        const plays = [...ending.position.plays];
        for (const card of [option.card, ...option.lastCards]) {
          const turn = { ...ending.position, plays: [...plays] };
          const seat = present(seatToPlay(turn), 'next seat');
          const hand = playedBy(deal, seat).filter(
            (held) => !plays.includes(held)
          );
          expect(legalCards(turn, seat, hand)).toContain(card);
          plays.push(card);
        }
        expect(dealScores(takenPoints({ ...deal, plays }), format)).toEqual(
          option.scores
        );
      }
    }
  });
}

test('practice never assumes a scoring choice for an alternative moon shot', () => {
  const deal = recorded(start + 'AH3H4H5HTH6H7HJH8HKH9HQH');
  const rules = { ...DEFAULT_HEARTS_RULES, moon: 'choice' } as const;
  expect(practiceEnding(deal)?.actual.card).toBe('JH');
  expect(practiceEnding({ ...deal, rules })).toBeNull();
  expect(
    practiceEnding({ ...recorded(start + moon), rules })?.actual.card
  ).toBe('8H');
});

test('a Spot saving can be a Classic tie, so only Spot offers the decision', () => {
  const cards = start + 'AH3H4H7H9H5H6H8HTHJHQHKH';
  expect(practiceEnding(recorded(cards))).toBeNull();
  const ending = present(practiceEnding(recorded(cards, 'spot')), 'a saving');
  expect(ending.actual.scores).toEqual([46, 83, 0, 0]);
  expect(ending.best.scores).toEqual([33, 55, 0, 41]);
  expect(ending.best.lastWinner).toBe(3);
});

test('unrevealed, duplicate, impossible and mis-scored records give no advice', () => {
  const deal = recorded(start + moon);
  expect(practiceEnding({ ...deal, phase: 'play' })).toBeNull();
  expect(
    practiceEnding({ ...deal, plays: deal.plays.slice(0, 51) })
  ).toBeNull();
  expect(
    practiceEnding({ ...deal, plays: [...deal.plays.slice(0, 51), '2C'] })
  ).toBeNull();
  expect(practiceEnding({ ...deal, last: [0, 26, 0, 0] })).toBeNull();
  expect(
    practiceEnding(
      recorded(start.replace('3C', '2D').replace('JC2D', 'JC3C') + moon)
    )
  ).toBeNull();
});

test('the last player must follow hearts even with two cards left', () => {
  const cards =
    start.replace('QSTSJS2H', 'QSJH2HJS') + moon.slice(0, -2) + 'TS';
  const deal = recorded(cards);
  const position: HeartsPosition = {
    ...deal,
    phase: 'play',
    plays: deal.plays.slice(0, 47),
  };
  expect(legalCards(position, 0, ['TS', '8H'])).toEqual(['8H']);
  expect(practiceEnding(deal)).toBeNull();
});
