import { expect, test } from 'bun:test';
import { racePlan } from '../src/race/model';

test('the starting rider size respects a saved choice on both layouts', () => {
  for (const mode of ['compact', 'wide'] as const) {
    for (const preference of ['regular', 'large'] as const) {
      expect(racePlan(mode, preference)).toEqual({
        heads: preference,
        showKeys: mode === 'wide',
      });
    }
  }
  expect(racePlan('wide', 'automatic')).toEqual({
    heads: 'regular',
    showKeys: true,
  });
  expect(racePlan('compact', 'automatic')).toEqual({
    heads: 'large',
    showKeys: false,
  });
});
