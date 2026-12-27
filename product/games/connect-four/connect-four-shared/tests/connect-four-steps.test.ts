import { expect, test } from 'bun:test';
import { parseRulesAction } from '@product/connect-four-shared/connect-four-steps';
import type { ConnectFourConfig } from '@product/connect-four-shared/connect-four-config';

test('parseRulesAction returns null for an unknown board preset', () => {
  const bogus = {
    mode: 'classic',
    board: 'bogus',
    targetWins: 1,
  } as unknown as ConnectFourConfig;
  expect(parseRulesAction('0', bogus)).toBeNull();
  expect(parseRulesAction('p0', bogus)).toBeNull();
});

test('parseRulesAction still parses a known board', () => {
  expect(
    parseRulesAction('0', { mode: 'classic', board: '7x6', targetWins: 1 })
  ).toEqual({ kind: 'drop', column: 0 });
});
