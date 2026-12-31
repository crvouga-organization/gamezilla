import { expect, test } from 'bun:test';
import { parseTlcOutput } from '@platform/formal-tools-server/tlc-output';

test('a completed run reports its final counts including thousands separators', () => {
  const result = parseTlcOutput(
    'safety.cfg',
    0,
    [
      '25 states generated, 10 distinct states found',
      '8,950 states generated, 4,130 distinct states found',
      'Model checking completed. No error has been found.',
    ].join('\n')
  );
  expect(result.statesGenerated).toBe(8950);
  expect(result.distinctStates).toBe(4130);
});
