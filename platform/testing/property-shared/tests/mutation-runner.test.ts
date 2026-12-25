import { expect, test } from 'bun:test';
import {
  baselinePassed,
  detected,
  failedTestRun,
  verifyMutations,
} from '@platform/property-shared/mutation-runner';

test('only a completed assertion failure with the injected defect counts as a kill', () => {
  const target = { id: 'lost-write', evidence: /missing record/ };
  const log = [
    'Injected lost-write',
    'error: expect(received).toEqual(expected)',
    'missing record',
    '(fail) keeps committed writes',
    ' 1 fail',
    ' 1 expect() calls',
    'Ran 1 test across 1 file. [21.00ms]',
  ].join('\n');
  expect(detected(1, log, target)).toBe(true);
  for (const status of [null, 0, 2])
    expect(detected(status, log, target)).toBe(false);
  for (const line of log
    .split('\n')
    .filter((s) => !s.includes('expect() calls'))) {
    expect(detected(1, log.replace(line, ''), target), line).toBe(false);
  }
  for (const failure of [
    'timed out',
    'Unhandled error',
    'SyntaxError:',
    ' 1 skip',
    ' 1 todo',
    ' 2 errors',
    'Injected lost-write',
    'Injected other-write',
  ]) {
    expect(detected(1, log + '\n' + failure, target), failure).toBe(false);
  }
});

test('an empty, filtered or already mutated run cannot establish a baseline', () => {
  const clean = ' 2 pass\n 0 fail\nRan 2 tests across 1 file. [12.00ms]';
  expect(baselinePassed(0, clean)).toBe(true);
  for (const log of [
    clean.replace('2 pass', '0 pass'),
    ' 2 pass\n 0 fail',
    clean + '\n 1 error',
    clean + '\n 1 skip',
    clean + '\n 1 todo',
    'Injected broken\n' + clean,
  ]) {
    expect(baselinePassed(0, log)).toBe(false);
  }
});

test('a campaign cannot replace a missing defect with a duplicate or no-op', () => {
  const original = {
    id: 'lost-write',
    file: 'src/store.ts',
    find: 'return true',
    replace: 'return false',
    evidence: /missing record/,
    test: 'tests/store.test.ts',
  };
  for (const mutants of [[], [{ ...original, id: ' ' }], [original, original]])
    expect(() => verifyMutations({ entry: import.meta, mutants })).toThrow(
      'unique mutation IDs'
    );
  for (const mutants of [
    [original, { ...original, id: 'different-name' }],
    [{ ...original, replace: original.find }],
    [{ ...original, find: '' }],
  ])
    expect(() => verifyMutations({ entry: import.meta, mutants })).toThrow(
      'distinct source changes'
    );
});

test('mutation evidence requires a completed failing case, not a runner error', () => {
  const failure =
    '(fail) never leaves a half-applied schema\n 1 fail\nRan 1 test across 1 file.';
  expect(failedTestRun(1, failure)).toBe(true);
  for (const status of [0, 124, 137, null])
    expect(failedTestRun(status, failure)).toBe(false);
  for (const log of [
    'error: importing mutant',
    ' 0 pass\n 0 fail',
    '(fail) interrupted',
    'error: Could not resolve module\n' + failure,
    'timed out\n' + failure,
    ' 1 fail\nRan 1 test across 1 file.',
  ])
    expect(failedTestRun(1, log)).toBe(false);
});
