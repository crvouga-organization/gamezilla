import { expect, test } from 'bun:test';
import { checkSeededProperty } from '@platform/property-shared/check-property';
import fc from 'fast-check';

function belowTen(seen: number[]): fc.IAsyncProperty<[number]> {
  return fc.asyncProperty(fc.nat({ max: 1000 }), async (value) => {
    seen.push(value);
    if (value >= 10) throw new Error('too large');
  });
}

test('one seed always generates, fails and shrinks the same way', async () => {
  const first: number[] = [];
  const second: number[] = [];
  const params = { seed: 7, numRuns: 50 };
  const report = await checkSeededProperty(belowTen(first), params);
  await checkSeededProperty(belowTen(second), params);
  expect(second).toEqual(first);
  expect(report.failed).toBe(true);
  expect(report.counterexample).toEqual([10]);
});

test('an example is tried first and shrinks from there', async () => {
  const seen: number[] = [];
  const report = await checkSeededProperty(belowTen(seen), {
    seed: 7,
    numRuns: 1,
    examples: [[800]],
  });
  expect(seen[0]).toBe(800);
  expect(report.counterexample).toEqual([10]);
});

test.each([
  { seed: 0.5, numRuns: 1 },
  { seed: 1, numRuns: 0 },
])('refuses a run nobody could repeat: %p', async (params) => {
  await expect(checkSeededProperty(belowTen([]), params)).rejects.toThrow(
    RangeError
  );
});
