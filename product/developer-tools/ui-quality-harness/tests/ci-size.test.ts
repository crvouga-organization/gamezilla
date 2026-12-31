import { describe, expect, test } from 'bun:test';
import { computeShardCount, runWeight } from '../scripts/ci-size';

describe('CI shard sizing', () => {
  test('sizes CI shards within live runner headroom and work floor', () => {
    const cases = [
      [{ scenarioCount: 400, requestedMax: 16, occupiedRunners: 0 }, 4],
      [{ scenarioCount: 2400, requestedMax: 18, occupiedRunners: 92 }, 12],
      [{ scenarioCount: 50, requestedMax: 6, occupiedRunners: 0 }, 1],
      [{ scenarioCount: 250, requestedMax: 6, occupiedRunners: 0 }, 3],
    ] as const;
    for (const [options, expected] of cases)
      expect(computeShardCount(options)).toBe(expected);
  });

  test('caps PR sweeps to requestedMax while keeping contended large sweeps moving', () => {
    const cases = [
      [{ scenarioCount: 4845, requestedMax: 12, occupiedRunners: 32 }, 12],
      [{ scenarioCount: 4845, requestedMax: 18, occupiedRunners: 32 }, 18],
      [{ scenarioCount: 3063, requestedMax: 18, occupiedRunners: 140 }, 8],
      [{ scenarioCount: 3063, requestedMax: 3, occupiedRunners: 140 }, 3],
      [{ scenarioCount: 150, requestedMax: 18, occupiedRunners: 103 }, 1],
    ] as const;
    for (const [options, expected] of cases)
      expect(computeShardCount(options)).toBe(expected);
  });
});

test('weighs each live run by the runners it holds', () => {
  for (const [path, weight] of [
    ['.github/workflows/verify-pr.yml', 20],
    ['.github/workflows/ui-quality.yml', 12],
    ['.github/workflows/exploratory-testing.yml', 4],
    ['.github/workflows/deploy.yml', 3],
    ['dynamic/github-code-scanning/codeql', 1],
    ['.github/workflows/factory-scope.yml', 0],
  ] as const) {
    expect(runWeight({ id: 1, path }, '99')).toBe(weight);
    expect(runWeight({ id: 99, path }, '99')).toBe(0);
  }
});
