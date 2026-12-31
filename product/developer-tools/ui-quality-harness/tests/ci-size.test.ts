import { expect, test } from 'bun:test';
import { computeShardCount } from '../scripts/ci-size';

test.each([
  [1, 16, 1],
  [120, 18, 1],
  [121, 18, 2],
  [400, 16, 4],
  [4845, 3, 3],
  [4845, 30, 18],
])(
  'partition %i scenarios into at most %i shards',
  (scenarioCount, requestedMax, count) => {
    expect(computeShardCount({ scenarioCount, requestedMax })).toBe(count);
  }
);
