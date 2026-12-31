import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { coverageQueue, coverageShare } from './coverage-schedule';
import { parseOptions } from './verify-coverage';

test('regression: coverage-worker-contention — instrumented suites run serially by default', () => {
  expect(parseOptions([], { VERIFY_COVERAGE_JOBS: '2' }).jobs).toBe(2);
  expect(parseOptions(['--jobs=1'], { VERIFY_COVERAGE_JOBS: '2' }).jobs).toBe(
    1
  );
  expect(parseOptions([]).jobs).toBe(1);
  expect(parseOptions(['--jobs=2']).jobs).toBe(2);
  expect(parseOptions(['--jobs', '3']).jobs).toBe(3);
});

test('hosted coverage bounds worker counts and keeps explicit overrides', () => {
  expect(parseOptions([], { VERIFY_COVERAGE_JOBS: '3' }).jobs).toBe(3);
  expect(parseOptions([], { VERIFY_COVERAGE_JOBS: '30' }).jobs).toBe(1);
  expect(parseOptions(['--jobs=1'], { VERIFY_COVERAGE_JOBS: '3' }).jobs).toBe(
    1
  );
});

test('parallel coverage starts long suites first without splitting batches or dropping unknowns', () => {
  const item = (name: string) => ({ plan: { name } });
  const first = [item('small')];
  const other = [item('other')];
  const mixed = [item('tiny'), item('@product/app-shell-harness')];
  const longest = [item('@product/game-plugins-harness')];
  const input = [first, mixed, other, longest];
  expect(coverageQueue(input, 3)).toEqual([longest, mixed, first, other]);
  expect(coverageQueue(input, 1)).toEqual([first, mixed, other, longest]);
});

// regression: nightly-coverage-one-runner-deadline
test('coverage parts share every batch exactly once and the longest suites land on different parts', () => {
  const item = (name: string) => ({ plan: { name } });
  const batches = [
    [item('a')],
    [item('@product/game-plugins-harness')],
    [item('b'), item('c')],
    [item('@product/app-shell-harness')],
    [item('@platform/sync-engine-harness')],
    [item('d')],
  ];
  const whole = coverageShare(batches, { index: 0, count: 1 });
  expect(whole).toEqual(batches);
  const first = coverageShare(batches, { index: 0, count: 2 });
  const second = coverageShare(batches, { index: 1, count: 2 });
  expect([...first, ...second].length).toBe(batches.length);
  expect(new Set([...first, ...second])).toEqual(new Set(batches));
  expect(first).toContain(present(batches[1], 'batch 1'));
  expect(second).toContain(present(batches[3], 'batch 3'));
  expect(second).toContain(present(batches[4], 'batch 4'));
  expect(coverageShare(batches, { index: 0, count: 2 })).toEqual(first);
  expect(() => coverageShare(batches, { index: 2, count: 2 })).toThrow();
});
