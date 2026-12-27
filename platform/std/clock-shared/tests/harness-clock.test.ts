import { describe, expect, test } from 'bun:test';

import { createHarnessClock } from '@platform/clock-shared/harness-clock';

describe('createHarnessClock', () => {
  test('clock advance fires setTimeout', () => {
    const { clock, timers } = createHarnessClock({ startMs: 0 });
    let hit = 0;
    timers.setTimeout(() => {
      hit += 1;
    }, 100);
    expect(hit).toBe(0);
    clock.advance(99);
    expect(hit).toBe(0);
    clock.advance(1);
    expect(hit).toBe(1);
  });

  test('clock reset rewinds and drops pending timers', () => {
    const { clock, timers } = createHarnessClock({ startMs: 100 });
    let hit = 0;
    timers.setTimeout(() => {
      hit += 1;
    }, 50);
    clock.reset(20);
    expect(clock.now()).toBe(20);
    clock.advance(100);
    expect(hit).toBe(0);
  });

  test('nextDueAt returns soonest pending timer', () => {
    const { clock, timers } = createHarnessClock({ startMs: 0 });
    expect(clock.nextDueAt()).toBeNull();
    timers.setTimeout(() => undefined, 200);
    timers.setTimeout(() => undefined, 50);
    expect(clock.nextDueAt()).toBe(50);
    clock.advance(50);
    expect(clock.nextDueAt()).toBe(200);
  });

  test('interval fires once per period and callbacks observe their due time', () => {
    const { clock, timers } = createHarnessClock({ startMs: 0 });
    const seen: number[] = [];
    timers.setInterval(() => seen.push(clock.now()), 10);
    clock.advance(100);
    expect(seen).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    expect(clock.nextDueAt()).toBe(110);
  });

  test('one-shots fire in due order and observe their due time', () => {
    const { clock, timers } = createHarnessClock({ startMs: 0 });
    const seen: number[] = [];
    timers.setTimeout(() => seen.push(clock.now()), 20);
    timers.setTimeout(() => seen.push(clock.now()), 10);
    clock.advance(30);
    expect(seen).toEqual([10, 20]);
    expect(clock.now()).toBe(30);
  });

  test('timers scheduled from a callback fire within the same advance when due', () => {
    const { clock, timers } = createHarnessClock({ startMs: 0 });
    const seen: number[] = [];
    timers.setTimeout(() => {
      seen.push(clock.now());
      timers.setTimeout(() => seen.push(clock.now()), 5);
    }, 10);
    clock.advance(30);
    expect(seen).toEqual([10, 15]);
  });

  test('set refuses a non-finite delay instead of losing the timer', () => {
    const { timers } = createHarnessClock({ startMs: 0 });
    expect(() => timers.setTimeout(() => undefined, Number.NaN)).toThrow();
    expect(() => timers.setTimeout(() => undefined, Number.POSITIVE_INFINITY)).toThrow();
    expect(() => timers.setInterval(() => undefined, Number.NaN)).toThrow();
  });

  test('pendingOneShotCount ignores intervals', () => {
    const { clock, timers } = createHarnessClock({ startMs: 0 });
    timers.setInterval(() => undefined, 500);
    expect(clock.pendingOneShotCount()).toBe(0);
    timers.setTimeout(() => undefined, 100);
    timers.setTimeout(() => undefined, 200);
    expect(clock.pendingOneShotCount()).toBe(2);
    clock.advance(100);
    expect(clock.pendingOneShotCount()).toBe(1);
  });
});
