import { expect, test } from 'bun:test';
import {
  baselinePassed,
  detected,
} from '@pkgs/property-shared-ts/mutation-runner';

test('only a completed assertion failure with the injected defect counts as a kill', () => {
  const target = { id: 'lost-write', evidence: /missing record/ };
  const log = [
    'Injected lost-write',
    'error: expect(received).toEqual(expected)',
    'missing record',
    '(fail) keeps committed writes',
    ' 1 fail',
    ' 1 expect() calls',
  ].join('\n');
  expect(detected(1, log, target)).toBe(true);
  for (const status of [null, 0, 2])
    expect(detected(status, log, target)).toBe(false);
  for (const line of log.split('\n').slice(0, 5)) {
    expect(detected(1, log.replace(line, ''), target), line).toBe(false);
  }
  for (const failure of ['timed out', 'Unhandled error', 'SyntaxError:']) {
    expect(detected(1, log + '\n' + failure, target), failure).toBe(false);
  }
});

test('an empty, filtered or already mutated run cannot establish a baseline', () => {
  const clean = ' 2 pass\n 0 fail';
  expect(baselinePassed(0, clean)).toBe(true);
  for (const log of [
    ' 0 pass\n 0 fail',
    clean + '\n 1 skip',
    clean + '\n 1 todo',
    'Injected broken\n' + clean,
  ]) {
    expect(baselinePassed(0, log)).toBe(false);
  }
});
