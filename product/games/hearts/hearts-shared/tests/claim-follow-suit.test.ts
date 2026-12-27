import { expect, test } from 'bun:test';
import { stepHearts } from '@product/hearts-shared/hearts-actions';
import { DECK } from '@product/hearts-shared/hearts-cards';
import type { HeartsPosition } from '@product/hearts-shared/hearts-position';

function positionWithRemaining(remaining: readonly string[]): HeartsPosition {
  const remainingSet = new Set(remaining);
  const plays = DECK.filter((card) => !remainingSet.has(card)).slice(0, 44);
  return {
    deal: 1,
    phase: 'play',
    scores: [0, 0, 0, 0],
    lead: 0,
    plays,
    last: null,
  };
}

test('claim rejects a sequence where a follower discards while holding the led suit', () => {
  const position = positionWithRemaining([
    'AS',
    'KS',
    'AH',
    'KH',
    'QS',
    'JS',
    '2S',
    '2H',
  ]);
  const illegal = ['AS', 'AH', 'KH', 'QS', 'KS', 'JS', '2S', '2H'].join('');
  expect(stepHearts(position, `claim:${illegal}+deal`)).toBeNull();
});

test('claim accepts the legal equivalent sequence', () => {
  const position = positionWithRemaining([
    'AS',
    'KS',
    'AH',
    'KH',
    'QS',
    'JS',
    '2S',
    '2H',
  ]);
  const legal = ['AS', 'QS', 'JS', '2S', 'KS', 'AH', 'KH', '2H'].join('');
  const result = stepHearts(position, `claim:${legal}+deal`);
  expect(result?.position.phase).toBe('pass');
});
