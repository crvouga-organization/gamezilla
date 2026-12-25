import { expect, test } from 'bun:test';
import { coverageRange } from '@product/test-world-harness/critical-measures';

const base = '1'.repeat(40);
const head = '2'.repeat(40);
const merge = '3'.repeat(40);
const moved = '4'.repeat(40);
const env = {
  PR_BASE: base,
  PR_HEAD: head,
  GITHUB_EVENT_NAME: 'pull_request',
  GITHUB_SHA: merge,
};
const newer = (from: string, to: string) => from === base && to === moved;

test('a merge to main during PR checkout is measured against the merge commit that was checked out (regression: #3369)', () => {
  expect(coverageRange(env, merge, moved + ' ' + head, newer)).toBe(
    moved + '..' + merge
  );
});

test('a merge commit that is not the event head on a newer main is still refused', () => {
  const range = (parents: string, descends = newer) =>
    coverageRange(env, merge, parents, descends);
  for (const wrong of [head + ' ' + moved, moved + ' ' + merge, moved, ''])
    expect(() => range(wrong)).toThrow('PR merge parents changed');
  expect(() => range('5'.repeat(40) + ' ' + head)).toThrow();
  expect(() => range(moved + ' ' + head + ' ' + base)).toThrow();
  expect(() => range(moved + ' ' + head, () => false)).toThrow();
  expect(() => coverageRange(env, head, moved + ' ' + head, newer)).toThrow(
    'Checked-out revision changed'
  );
});
