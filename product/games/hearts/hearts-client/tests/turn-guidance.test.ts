import { expect, test } from 'bun:test';
import { heartsFrame } from '@product/hearts-client/hearts-frame';
import {
  handCards,
  tableSeats,
} from '@product/hearts-client/hearts-table-view';
import {
  encodeHearts,
  INITIAL_HEARTS,
} from '@product/hearts-shared/hearts-position';
import { MATCHED_HEARTS_RULES } from '@product/hearts-shared/hearts-variants';

test('hand counts follow the trick winner when replaying the next lead', () => {
  const position = {
    ...INITIAL_HEARTS,
    phase: 'play',
    lead: 0,
    plays: ['2C', '3C', '4C', '5C'],
  } as const;
  const board = {
    orientation: 'red',
    committed: [],
    testId: 'table',
    hand: null,
  } as const;
  expect(
    tableSeats({ ...board, position }).map((seat) => seat.facts[0])
  ).toEqual(['12 cards', '12 cards', '12 cards', '12 cards']);
  const next = tableSeats({
    ...board,
    position: { ...position, plays: [...position.plays, '2S'] },
  });
  expect(next.map((seat) => seat.facts[0])).toEqual([
    '12 cards',
    '11 cards',
    '12 cards',
    '12 cards',
  ]);
});

// regression: hearts-legal-spades-below-refused-diamonds
test('following a spade puts the legal spade before a refused diamond', () => {
  const cards = handCards(
    {
      position: encodeHearts({
        deal: 4,
        phase: 'play',
        scores: [0, 0, 0, 0],
        lead: 0,
        plays: ['2C', '3C', '4C', '5C', '2S'],
        last: null,
      }),
      orientation: 'white',
      hand: '9DQS',
      interactive: true,
      commitment: null,
    },
    []
  );
  expect(cards.map((card) => card.id)).toEqual(['QS', '9D']);
  expect(cards[0]?.enabled).toBe(true);
  expect(cards[1]?.refusal).toBeDefined();
});

// regression: hearts-pending-pass-instruction-conflicts
test('the phase heading never asks to pass again while acknowledgement is pending', () => {
  const text = heartsFrame.turnStatus(
    encodeHearts(INITIAL_HEARTS),
    'white',
    [],
    () => null
  );
  expect(text).toBe('Passing to the left');
  expect(text).not.toContain('Nobody has passed');
});

test('only a player whose pass is confirmed sees a completed pass', () => {
  const position = encodeHearts(INITIAL_HEARTS);
  expect(heartsFrame.turnStatus(position, 'white', ['white'], () => null)).toBe(
    'Passed to the left'
  );
  expect(heartsFrame.turnStatus(position, 'black', ['white'], () => null)).toBe(
    'Passing to the left'
  );
  expect(heartsFrame.turnStatus(position, null, ['white'], () => null)).toBe(
    'Passing to the left'
  );
});

// regression: hearts-local-turn-compass-decoding
test('North looking at their turn hears Your turn', () => {
  const position = encodeHearts({
    deal: 4,
    phase: 'play',
    scores: [12, 30, 8, 28],
    lead: 0,
    plays: ['2C', '3C'],
    last: null,
  });
  expect(heartsFrame.turnStatus(position, 'red', [], () => null)).toBe(
    'Your turn.'
  );
  expect(heartsFrame.turnStatus(position, null, [], () => null)).toBe(
    'North to play.'
  );
});

test('a tie that is played on says so before the next deal, and only then', () => {
  const guidance = (scores: readonly number[]) =>
    heartsFrame.turnStatus(
      encodeHearts({
        deal: 6,
        phase: 'play',
        rules: MATCHED_HEARTS_RULES,
        scores,
        lead: 0,
        plays: [],
        last: [0, 4, 6, 16],
      }),
      'white',
      [],
      () => null
    );
  expect(guidance([60, 60, 80, 113])).toContain(
    'Tied for the lowest score, so play goes on.'
  );
  expect(guidance([60, 60, 80, 84])).not.toContain('Tied');
});
