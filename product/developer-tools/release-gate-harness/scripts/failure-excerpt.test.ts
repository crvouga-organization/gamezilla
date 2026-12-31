import { expect, test } from 'bun:test';
import {
  FAILURE_BLOCK_CHARS,
  FAILURE_EXCERPT_CHARS,
  FAILURE_TAIL_CHARS,
  failureExcerpt,
} from './failure-excerpt';

function passes(count: number): string {
  return Array.from(
    { length: count },
    (_, index) =>
      `::group::tests/late-${String(index)}.test.ts:\n(pass) a later test number ${String(index)} that passed [12.00ms]\n::endgroup::`
  ).join('\n');
}

const FAILURE = [
  '::group::tests/quad.test.ts:',
  '(pass) an earlier test passed [1.00ms]',
  'error: until: predicate not met within 1000ms of virtual time (100 polls)',
  '      at advanceTime (src/run.ts:219:13)',
  '(fail) four people ride one found Quad [88163.50ms]',
  '::endgroup::',
].join('\n');

const SUMMARY = '\n 911 pass\n 1 fail\nRan 912 tests across 183 files.';

// regression: coverage-failure-text-cut-to-the-last-characters
test('a failed package keeps its failing test’s error, even when thousands of characters of passes follow it', () => {
  const output = `${FAILURE}\n${passes(200)}${SUMMARY}`;
  expect(output.slice(-FAILURE_TAIL_CHARS)).not.toContain('predicate not met');
  const excerpt = failureExcerpt(output);
  expect(excerpt).toContain(
    'error: until: predicate not met within 1000ms of virtual time (100 polls)'
  );
  expect(excerpt).toContain('at advanceTime (src/run.ts:219:13)');
  expect(excerpt).toContain('(fail) four people ride one found Quad');
  expect(excerpt).not.toContain('an earlier test passed');
  expect(excerpt.endsWith('Ran 912 tests across 183 files.')).toBe(true);
});

test('a failure printed twice is kept once, and one inside the tail is not repeated', () => {
  const twice = failureExcerpt(`${FAILURE}\n${FAILURE}\n${passes(200)}`);
  expect(twice.split('predicate not met').length - 1).toBe(1);
  const near = failureExcerpt(`${FAILURE}${SUMMARY}`);
  expect(near.split('predicate not met').length - 1).toBe(1);
});

test('an error that crashes between tests is kept', () => {
  const crash = [
    '# Unhandled error between tests',
    '-------------------------------',
    "error: Cannot find module 'react/jsx-dev-runtime'",
    '-------------------------------',
  ].join('\n');
  const excerpt = failureExcerpt(`${crash}\n${passes(200)}`);
  expect(excerpt).toContain("Cannot find module 'react/jsx-dev-runtime'");
});

test('many failures stay within the budget and say how many were left out', () => {
  const huge = (index: number) =>
    `::group::tests/x.test.ts:\n${'e'.repeat(FAILURE_BLOCK_CHARS * 2)}\n(fail) failure ${String(index)} [1ms]\n::endgroup::`;
  const output = `${Array.from({ length: 20 }, (_, index) => huge(index)).join('\n')}\n${passes(200)}`;
  const excerpt = failureExcerpt(output);
  expect(excerpt.length).toBeLessThanOrEqual(
    FAILURE_EXCERPT_CHARS + FAILURE_TAIL_CHARS + 100
  );
  expect(excerpt).toContain('more characters');
  expect(excerpt).toMatch(/… \d+ more failing tests left out/);
});

test('output with no failing test lines is its tail', () => {
  const output = `${passes(200)}\nerror: script "test" exited with code 1`;
  expect(failureExcerpt(output)).toBe(output.slice(-FAILURE_TAIL_CHARS).trim());
});
