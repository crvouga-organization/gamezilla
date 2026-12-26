import { describe, expect, test } from 'bun:test';
import { computeShardCount, runWeight } from '../scripts/ci-size';

describe('CI shard sizing', () => {
  test('sizes CI shards within live runner headroom and work floor', () => {
    const cases = [
      [{ scenarioCount: 400, requestedMax: 16, occupiedRunners: 0 }, 4],
      [{ scenarioCount: 2400, requestedMax: 18, occupiedRunners: 6 }, 12],
      [{ scenarioCount: 50, requestedMax: 6, occupiedRunners: 0 }, 1],
      [{ scenarioCount: 250, requestedMax: 6, occupiedRunners: 0 }, 3],
    ] as const;
    for (const [options, expected] of cases)
      expect(computeShardCount(options)).toBe(expected);
  });

  test('caps PR sweeps to requestedMax while keeping contended large sweeps moving', () => {
    const cases = [
      [{ scenarioCount: 4642, requestedMax: 6, occupiedRunners: 0 }, 6],
      [{ scenarioCount: 3063, requestedMax: 18, occupiedRunners: 20 }, 4],
      [{ scenarioCount: 3063, requestedMax: 3, occupiedRunners: 20 }, 3],
      [{ scenarioCount: 150, requestedMax: 18, occupiedRunners: 17 }, 1],
    ] as const;
    for (const [options, expected] of cases)
      expect(computeShardCount(options)).toBe(expected);
  });
});

test('counts only the runs that a pull request waits for', () => {
  expect(
    runWeight({ id: 1, path: '.github/workflows/verify-pr.yml' }, '99')
  ).toBe(1);
  expect(
    runWeight({ id: 2, path: 'dynamic/github-code-scanning/codeql' }, '99')
  ).toBe(1);
  expect(
    runWeight({ id: 3, path: '.github/workflows/factory-scope.yml' }, '99')
  ).toBe(0);
  expect(
    runWeight(
      { id: 4, path: '.github/workflows/exploratory-testing.yml' },
      '99'
    )
  ).toBe(0);
  expect(
    runWeight({ id: 99, path: '.github/workflows/ui-quality.yml' }, '99')
  ).toBe(0);
});
