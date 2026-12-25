// @io-wall-ok clock
import { expect, test } from 'bun:test';
import type { Assert } from '@platform/assert-shared/assert';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';

const ITERATIONS = 200_000;
const BUDGET_MS = 500;

test('passing assertions stay within production latency budget', () => {
  const a: Assert = assert;
  const set = new Set(['a', 'b', 'c']);
  const started = performance.now();
  for (let i = 0; i < ITERATIONS; i++) {
    a.ok(i >= 0, 'non-negative loop index');
    a.defined(i, 'defined index');
    a.inRange(i, 0, ITERATIONS, 'index in range');
    a.contains(set, 'b', 'known key');
    present(i, 'index');
  }
  const elapsedMs = performance.now() - started;
  expect(elapsedMs).toBeLessThan(BUDGET_MS);
});
