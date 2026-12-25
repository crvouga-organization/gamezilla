import { expect, test } from 'bun:test';
import { parseDistinctStates } from '@libs/game-session-formal-harness-ts/tlc';

test('the state count is the final total, not an earlier progress report', () => {
  const output = [
    'Progress(11): 2,391 states generated (2,391 s/min), 935 distinct states found (935 ds/min), 206 states left on queue.',
    '5261 states generated, 1816 distinct states found, 0 states left on queue.',
  ].join('\n');
  expect(parseDistinctStates(output)).toBe(1816);
});
