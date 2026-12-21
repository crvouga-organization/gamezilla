// @io-wall-ok clock
import { expect, test } from 'bun:test';
import type { Assert } from '@pkgs/assert-root-shared-ts/assert';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';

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
