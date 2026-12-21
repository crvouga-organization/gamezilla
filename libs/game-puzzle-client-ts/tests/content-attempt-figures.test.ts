import { expect, test } from 'bun:test';
import {
  attemptFigures,
  type FigureSource,
} from '@libs/game-puzzle-client-ts/content-attempt-figures';
import { i18n } from '@lingui/core';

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
