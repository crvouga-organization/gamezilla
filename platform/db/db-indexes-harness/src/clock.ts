import { assert } from '@platform/assert-shared/singleton';
import type { Clock } from '@platform/clock-shared/types';

export function createHarnessClock(
  startMs = 0
): Clock & { advance(ms: number): void } {
  assert.ok(Number.isFinite(startMs), 'startMs finite');
  let now = startMs;
  return {
    now: () => now,
    advance(ms: number) {
      assert.ok(ms >= 0, 'advance >= 0');
      now += ms;
    },
  };
}
