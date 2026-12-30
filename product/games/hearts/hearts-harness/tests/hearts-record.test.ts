import { expect, test } from 'bun:test';
import {
  SOUTH_VICTORY,
  SOUTH_VICTORY_LABELS,
} from '@product/hearts-harness/hearts-known-match';
import { readHeartsRecord } from '@product/hearts-harness/hearts-record-reading';
import { cardsInDeal } from '@product/hearts-harness/hearts-recorded-deal';
import { DECK } from '@product/hearts-shared/hearts-cards';
import { heartsRecord } from '@product/hearts-shared/hearts-game';
import { heartsRules } from '@product/hearts-shared/hearts-rules';

test('recorded deals preserve play order and reject missing, repeated or partial cards', () => {
  const deck = DECK.join('');
  expect(cardsInDeal(DECK.join(' '))).toEqual(DECK);
  for (const bad of [
    deck.slice(2),
    deck + 'A',
    deck.slice(0, -2) + deck.slice(0, 2),
  ]) {
    expect(() => cardsInDeal(bad)).toThrow('every card exactly once');
  }
  expect(SOUTH_VICTORY_LABELS).toHaveLength(SOUTH_VICTORY.length);
});

test('a Hearts record keeps the four participants, clock, outcome and move labels', () => {
  const names = ['Ada', 'Bo', 'Carlos', 'Dee'];
  const actions = ['pass:white', ...SOUTH_VICTORY.slice(1, 5)];
  const record = heartsRecord(
    heartsRules.replay(actions, actions.length),
    actions.join(' '),
    {
      participants: names.map((name) => ({ name, rating: null })),
      outcome: 'white',
      reason: 'resignation',
      timeControl: { daysPerMove: 3, minutes: 4320, incrementSeconds: 0 },
    }
  );
  const read = readHeartsRecord(record);
  expect(read.participants).toEqual(names);
  expect(read.clockChoice).toBe('3d');
  expect(read.result).toBe('white');
  expect(read.moves).toEqual(SOUTH_VICTORY_LABELS.slice(0, actions.length));
});

const FOUR_PEOPLE = {
  participants: ['Ada', 'Bo', 'Carlos', 'Dee'].map((name) => ({
    name,
    rating: null,
  })),
  reason: 'lowest score',
  timeControl: null,
};

test.each([
  { outcome: 'blue', said: 'East' },
  { outcome: ['white', 'red'], said: 'South, North' },
  { outcome: ['black', 'red', 'blue'], said: 'West, North, East' },
  { outcome: 'draw', said: 'South, West, North, East' },
] as const)(
  'a Hearts record naming $said as the winners is read back as won by exactly them',
  ({ outcome, said }) => {
    const record = heartsRecord(heartsRules.initial(), '', {
      ...FOUR_PEOPLE,
      outcome,
    });
    expect(record).toContain(`[Result "${said}"]`);
    expect(readHeartsRecord(record).result).toEqual(outcome);
  }
);

test.each(['', 'North, South', 'South, South', 'South, Center', 'south'])(
  'a Hearts record whose result reads "%s" is refused and never taken for a draw',
  (result) => {
    const record = heartsRecord(heartsRules.initial(), '', {
      ...FOUR_PEOPLE,
      outcome: 'white',
    });
    const unreadable = record.replace(
      '[Result "South"]',
      `[Result "${result}"]`
    );
    expect(unreadable).not.toBe(record);
    expect(() => readHeartsRecord(unreadable)).toThrow(/result/i);
  }
);
