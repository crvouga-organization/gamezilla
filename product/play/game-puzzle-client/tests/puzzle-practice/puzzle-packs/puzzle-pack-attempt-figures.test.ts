import { expect, test } from 'bun:test';
import { i18n } from '@lingui/core';
import {
  attemptFigures,
  attemptStatusLine,
  type FigureSource,
} from '@product/game-puzzle-client/puzzle-pack-attempt-figures';

i18n.loadAndActivate({ locale: 'en', messages: {} });

function source(valid: boolean): FigureSource {
  return {
    content: {
      rules: {
        validateDefinition: () =>
          valid ? { valid: true } : { valid: false, issues: [] },
      },
      statistics: () => ({ joined: 2, pairs: 5, moves: 12 }),
    },
    client: {
      frame: {
        stats: { joined: () => 'Pairs joined', moves: () => 'Moves' },
        statTotals: { joined: 'pairs' },
      },
    },
  };
}

// regression: puzzle-status-figures-beside-unreadable-error
test('an unreadable puzzle shows no counters next to its error', () => {
  expect(attemptFigures(source(false), 'broken', 'state')).toEqual([]);
});

test('a total reads as words, not a fraction', () => {
  expect(attemptFigures(source(true), 'fine', 'state')).toEqual([
    { key: 'joined', label: 'Pairs joined', value: '2 of 5' },
    { key: 'moves', label: 'Moves', value: '12' },
  ]);
  expect(attemptFigures(source(true), 'fine', undefined)).toEqual([]);
});

const figure = (key: string, value: string) => ({ key, label: key, value });

test('where an attempt stands reads as a sentence, not raw counters', () => {
  expect(
    attemptStatusLine([
      figure('connectedPairs', '2 of 5'),
      figure('coveredCells', '13 of 25'),
      figure('fillPercent', '52'),
    ])
  ).toBe('2 of 5 pairs joined, 52% filled');
  expect(attemptStatusLine([figure('moves', '1'), figure('pushes', '0')])).toBe(
    '1 move, 0 pushes'
  );
  expect(
    attemptStatusLine([figure('target', '60'), figure('score', '64')])
  ).toBe('64 of 60 points');
  expect(
    attemptStatusLine([{ key: 'left', label: 'Steps left', value: '4' }])
  ).toBe('Steps left 4');
});
