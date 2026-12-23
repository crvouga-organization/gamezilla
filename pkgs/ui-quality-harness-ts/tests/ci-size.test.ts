import { describe, expect, test } from 'bun:test';
import { computeShardCount, runWeight } from '../scripts/ci-size';

describe('CI shard sizing', () => {
  test('sizes CI shards within live runner headroom and work floor', () => {
    expect(
      computeShardCount({
        scenarioCount: 400,
        requestedMax: 16,
        occupiedRunners: 0,
      })
    ).toBe(16);
    expect(
      computeShardCount({
        scenarioCount: 400,
        requestedMax: 18,
        occupiedRunners: 6,
      })
    ).toBe(12);
    expect(
      computeShardCount({
        scenarioCount: 25,
        requestedMax: 16,
        occupiedRunners: 0,
      })
    ).toBe(3);
  });

  test('keeps large sweeps fanned out even under transient PR runner load', () => {
    expect(
      computeShardCount({
        scenarioCount: 3063,
        requestedMax: 18,
        occupiedRunners: 20,
      })
    ).toBe(12);
    expect(
      computeShardCount({
        scenarioCount: 3063,
        requestedMax: 8,
        occupiedRunners: 20,
      })
    ).toBe(8);
    expect(
      computeShardCount({
        scenarioCount: 150,
        requestedMax: 18,
        occupiedRunners: 17,
      })
    ).toBe(1);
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
